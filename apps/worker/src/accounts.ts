import {
  listPendingPlatformAccounts,
  recordPlatformAccountAttempt,
  syncEntitySources,
  type Database,
} from '@sheepfold/db';
import { searchWechatAccounts, subscribeWechatAccount } from '@sheepfold/sources/we-mp-rss';
import { createXSession, followXAccount, lookupFollowing } from '@sheepfold/sources/x-follow';
import type { Logger } from 'pino';

// 再多容易触发 X 的风控
const X_FOLLOWS_PER_DAY = 10;
// 公众平台的搜索很容易触发限频
const WECHAT_SUBSCRIPTIONS_PER_DAY = 1;

export interface AccountDeps {
  db: Database;
  logger: Logger;
  twitterAuthToken?: string | undefined;
  wechat?: { baseUrl: string; password: string; pausedUntil: Date | null } | undefined;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

const defaultSleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function followPendingXAccounts(deps: AccountDeps): Promise<void> {
  if (!deps.twitterAuthToken) return;
  const pending = await listPendingPlatformAccounts(deps.db, 'x');
  if (pending.length === 0) return;
  const now = () => deps.now?.() ?? new Date();
  const sleep = deps.sleep ?? defaultSleep;

  const session = await createXSession(deps.twitterAuthToken);
  const following = await lookupFollowing(
    session,
    pending.map((account) => account.handle),
  );
  for (const account of pending.filter((a) => following.has(a.handle))) {
    await recordPlatformAccountAttempt(deps.db, account.id, { linked: true }, now());
  }

  let followed = 0;
  for (const account of pending.filter((a) => !following.has(a.handle))) {
    if (followed >= X_FOLLOWS_PER_DAY) break;
    if (followed > 0) await sleep(60_000 + Math.random() * 120_000);
    const result = await followXAccount(session, account.handle);
    if (!result.ok) {
      await recordPlatformAccountAttempt(
        deps.db,
        account.id,
        { linked: false, error: result.error },
        now(),
      );
      deps.logger.warn({ handle: account.handle, error: result.error }, 'X 自动关注失败，今天停止');
      return;
    }
    await recordPlatformAccountAttempt(deps.db, account.id, { linked: true }, now());
    followed += 1;
  }
  deps.logger.info({ alreadyFollowing: following.size, followed }, 'X 关注名单已同步');
}

export async function subscribePendingWechat(deps: AccountDeps): Promise<void> {
  const wechat = deps.wechat;
  if (!wechat) return;
  const now = deps.now?.() ?? new Date();
  if (wechat.pausedUntil && now < wechat.pausedUntil) return;
  const pending = await listPendingPlatformAccounts(deps.db, 'wechat');
  for (const account of pending.slice(0, WECHAT_SUBSCRIPTIONS_PER_DAY)) {
    const options = { baseUrl: wechat.baseUrl, password: wechat.password };
    const match = (await searchWechatAccounts(options, account.handle)).find(
      (candidate) => candidate.nickname === account.handle,
    );
    if (!match) {
      await recordPlatformAccountAttempt(
        deps.db,
        account.id,
        { linked: false, error: '没搜到名称完全一致的公众号（也可能被公众平台限频），明天再试' },
        now,
      );
      continue;
    }
    const feedId = await subscribeWechatAccount(options, match);
    await recordPlatformAccountAttempt(
      deps.db,
      account.id,
      { linked: true, externalId: feedId },
      now,
    );
    if (account.entitySlug) await syncEntitySources(deps.db, account.entitySlug);
    deps.logger.info({ name: account.handle, feedId }, '已订阅公众号并生成信源');
  }
}
