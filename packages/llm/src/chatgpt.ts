import { randomUUID } from 'node:crypto';
import { chown, mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import * as oidc from 'openid-client';
import { z } from 'zod';
import { LlmGatewayError } from './gateway';

export const CHATGPT_BASE_URL = 'https://api.openai.com/v1';
const ISSUER = new URL('https://auth.openai.com');
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
// 首次登录用这个固定的入口名注册，回调里才发下正式的 client_id
const REGISTRATION_CLIENT = 'dynamic_agent_client';
const APP_NAME = 'Sheepfold';
const CALLBACK_PATH = '/auth/callback';
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const REFRESH_AHEAD_MS = 5 * 60_000;
const LOCK_STALE_MS = 60_000;
const LOCK_POLL_MS = 200;

const Session = z.object({
  clientId: z.string(),
  subject: z.string(),
  idToken: z.string(),
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresAt: z.number(),
});
type Session = z.infer<typeof Session>;

const Account = z.object({ hostId: z.string(), session: Session.nullable() });
type Account = z.infer<typeof Account>;

export function chatgptFile(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.LLM_CHATGPT_FILE || null;
}

async function readAccount(file: string): Promise<Account | null> {
  const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw new Error(`读取 ChatGPT 登录文件 ${file} 失败：${error.code ?? error.message}`);
  });
  if (text === null) return null;
  try {
    return Account.parse(JSON.parse(text));
  } catch {
    // 不带原始报错，里面可能有令牌
    throw new Error(`ChatGPT 登录文件 ${file} 的格式不对，删掉后重新登录`);
  }
}

async function writeAccount(file: string, account: Account): Promise<void> {
  const temp = `${file}.${String(process.pid)}.tmp`;
  await writeFile(temp, `${JSON.stringify(account, null, 2)}\n`, { mode: 0o600 });
  // 容器里是 root，宿主机上的命令行是普通用户，两边都要能读写
  if (process.getuid?.() === 0) {
    const owner = await stat(dirname(file));
    await chown(temp, owner.uid, owner.gid);
  }
  await rename(temp, file);
}

// 刷新令牌用一次就换，worker 和命令行同时刷新会让其中一边失效
async function withLock<T>(file: string, run: () => Promise<T>): Promise<T> {
  const lock = `${file}.lock`;
  for (;;) {
    try {
      await (await open(lock, 'wx')).close();
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const held = await stat(lock).catch(() => null);
      if (held && Date.now() - held.mtimeMs > LOCK_STALE_MS) await rm(lock, { force: true });
      else await sleep(LOCK_POLL_MS);
    }
  }
  try {
    return await run();
  } finally {
    await rm(lock, { force: true });
  }
}

async function configure(clientId: string): Promise<oidc.Configuration> {
  const config = await oidc.discovery(ISSUER, clientId, undefined, oidc.None());
  oidc.enableNonRepudiationChecks(config);
  return config;
}

type Tokens = oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers;

function toSession(clientId: string, tokens: Tokens, previous: Session | null): Session {
  return Session.parse({
    clientId,
    subject: tokens.claims()?.sub ?? previous?.subject,
    idToken: tokens.id_token ?? previous?.idToken,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? previous?.refreshToken,
    expiresAt: Date.now() + (tokens.expiresIn() ?? 0) * 1000,
  });
}

const UNUSABLE_REFRESH = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
]);

async function refresh(session: Session): Promise<Session> {
  try {
    const tokens = await oidc.refreshTokenGrant(
      await configure(session.clientId),
      session.refreshToken,
      { resource: CHATGPT_BASE_URL },
    );
    return toSession(session.clientId, tokens, session);
  } catch (error) {
    if (error instanceof oidc.ResponseBodyError && UNUSABLE_REFRESH.has(error.error))
      throw new LlmGatewayError(`ChatGPT 登录已失效（${error.error}），要重新登录`);
    throw new LlmGatewayError(
      `刷新 ChatGPT 令牌失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

const fresh = (session: Session) => session.expiresAt - Date.now() > REFRESH_AHEAD_MS;

export async function chatgptAccessToken(
  file: string,
  renew: (session: Session) => Promise<Session> = refresh,
): Promise<string> {
  const load = async () => {
    const account = await readAccount(file);
    if (!account?.session)
      throw new LlmGatewayError(`还没有登录 ChatGPT：${file} 里没有可用的登录`);
    return { hostId: account.hostId, session: account.session };
  };
  const { session } = await load();
  if (fresh(session)) return session.accessToken;
  return withLock(file, async () => {
    const latest = await load();
    if (fresh(latest.session)) return latest.session.accessToken;
    const renewed = await renew(latest.session);
    await writeAccount(file, { hostId: latest.hostId, session: renewed });
    return renewed.accessToken;
  });
}

async function waitForCallback(port: number, authorize: URL, show: (url: URL) => void) {
  const base = `http://127.0.0.1:${String(port)}`;
  const { promise, resolve, reject } = Promise.withResolvers<URL>();
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', base);
    if (url.pathname !== CALLBACK_PATH) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' })
      .end('<meta charset="utf-8"><title>电子羊圈</title>已收到授权，可以关掉这一页了。');
    resolve(url);
  });
  server.on('error', reject);
  const timer = setTimeout(
    () => reject(new Error('等了 10 分钟没有收到授权，重新运行一次')),
    LOGIN_TIMEOUT_MS,
  );
  server.listen(port, '127.0.0.1', () => show(authorize));
  try {
    return await promise;
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

export async function chatgptLogin(
  file: string,
  options: { port: number; show: (url: URL) => void },
): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const saved = await readAccount(file);
  const hostId = saved?.hostId ?? `urn:uuid:${randomUUID()}`;
  const session = saved?.session ?? null;
  if (!saved) await writeAccount(file, { hostId, session: null });

  const verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const authorize = oidc.buildAuthorizationUrl(
    await configure(session?.clientId ?? REGISTRATION_CLIENT),
    {
      redirect_uri: `http://127.0.0.1:${String(options.port)}${CALLBACK_PATH}`,
      scope: SCOPES,
      resource: CHATGPT_BASE_URL,
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      ext_agent_host_id: hostId,
      ...(session ? { id_token_hint: session.idToken } : { agent_name_hint: APP_NAME }),
    },
  );
  const callback = await waitForCallback(options.port, authorize, options.show);
  const clientId = session?.clientId ?? callback.searchParams.get('client_id');
  if (!callback.searchParams.has('error') && !clientId)
    throw new Error('授权回调里没有 client_id，注册没有完成，重新运行一次');
  const tokens = await oidc.authorizationCodeGrant(
    await configure(clientId ?? REGISTRATION_CLIENT),
    callback,
    {
      pkceCodeVerifier: verifier,
      expectedState: state,
      expectedNonce: nonce,
      idTokenExpected: true,
    },
    { resource: CHATGPT_BASE_URL },
  );
  if (!tokens.scope?.split(' ').includes(PLAN_SCOPE))
    throw new Error('授权里没有勾选使用 ChatGPT 套餐额度，重新运行一次并勾上');
  const next = toSession(clientId!, tokens, null);
  if (session && session.subject !== next.subject)
    throw new Error('这次登录的不是原来那个 ChatGPT 账号；要换账号就先删掉登录文件');
  await withLock(file, () => writeAccount(file, { hostId, session: next }));
}
