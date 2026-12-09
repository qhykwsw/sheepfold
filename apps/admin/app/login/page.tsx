import { getPlatformAccountSummary, type PcPartPlatformStatus } from '@sheepfold/db';
import {
  PC_PART_BLOCK_PAUSE_HOURS,
  PC_PART_DAILY_PAGE_LIMIT,
  PC_PART_REPEAT_BLOCK_HOURS,
} from '@sheepfold/domain';
import { ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CardGrid, PageShell } from '@/components/console/page-shell';
import { Notice } from '@/components/console/notice';
import { Fields, Panel, PanelHead, SubHead } from '@/components/console/panel';
import { Pill, toneOf } from '@/components/console/pill';
import { PcPartResumeButton } from '@/components/pc-part-actions';
import { PcPartDesktop } from '@/components/pc-part-desktop';
import { dayOf, stamp } from '@/lib/format';
import { loadLogins, weMpRssUrl, type LoginStatus } from '@/lib/logins';
import { RelativeTime } from '@/components/status';
import { resolveClock } from '@/lib/now';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: '登录' };
export const dynamic = 'force-dynamic';

type AccountSummary = Awaited<ReturnType<typeof getPlatformAccountSummary>>[number];

function Code({ children }: { children: ReactNode }) {
  return (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11.5px] text-foreground">
      {children}
    </code>
  );
}

function OutLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="link-ul inline-flex items-center gap-0.5 font-bold underline"
    >
      {children}
      <ExternalLink className="size-3" />
    </a>
  );
}

function Steps({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className="flex list-none flex-col gap-1.5 text-[13px] leading-relaxed [counter-reset:step]">
      {steps.map((step, i) => (
        <li
          key={i}
          className="relative pl-7 before:absolute before:top-0.5 before:left-0 before:grid before:size-[18px] before:place-items-center before:rounded-full before:bg-muted before:text-[11px] before:font-semibold before:text-muted-foreground before:content-[counter(step)] before:[counter-increment:step]"
        >
          {step}
        </li>
      ))}
    </ol>
  );
}

function accountProgress(
  account: AccountSummary | undefined,
  linked: string,
  pending: string,
): ReactNode {
  if (!account) return '还没有要接入的账号';
  return (
    <span>
      {linked} <b className="font-mono font-medium tabular-nums">{account.linked}</b>，{pending}{' '}
      <b className="font-mono font-medium tabular-nums">{account.pending}</b>
      {account.pending > 0 && account.lastError ? (
        <span className="block text-destructive">上次失败：{account.lastError}</span>
      ) : null}
    </span>
  );
}

function LoginCard({
  login,
  className = 'lg:col-span-6',
  children,
}: {
  login: LoginStatus;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Panel id={login.key} className={`col-span-12 ${className}`}>
      <PanelHead
        title={
          <span className="flex items-center gap-2">
            {login.label}
            <Pill tone={toneOf(login.tone)}>{login.word}</Pill>
          </span>
        }
        sub={login.text}
      />
      <div className="mt-4 flex flex-col gap-4">{children}</div>
    </Panel>
  );
}

function PcPartCard({
  login,
  status,
  today,
}: {
  login: LoginStatus;
  status: PcPartPlatformStatus;
  today: string;
}) {
  const resumable = status.state !== 'ok' || !status.seen;
  return (
    <LoginCard login={login}>
      <Fields
        items={[
          ['最近一次成功', login.lastOk ? `${stamp(login.lastOk, today)}（读到价格）` : '还没有'],
          ...(status.state !== 'ok'
            ? ([
                ['原因', status.message ?? '—'],
                ['停下的时间', <RelativeTime key="since" date={status.since} />],
              ] as [string, ReactNode][])
            : []),
          [
            '今天开页',
            <span key="pages" className="font-mono tabular-nums">
              {status.pagesToday} / {PC_PART_DAILY_PAGE_LIMIT}
            </span>,
          ],
          ['最近开页', <RelativeTime key="attempted" date={status.attemptedAt} />],
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        {resumable ? (
          <PcPartResumeButton platform={status.platform} />
        ) : (
          <span className="text-muted-foreground">
            {login.tone === 'ok' ? '采集正常，不用处理' : '已恢复采集，等下一场开商品页'}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <SubHead>怎么处理</SubHead>
        <Steps
          steps={[
            <>
              在下面的
              <a href="#pc-part-desktop" className="underline underline-offset-2">
                采价桌面
              </a>
              里点「开始操作」，在那个 Chrome 里打开{login.label}
              ，用采集账号登录；扫码、短信、滑块验证自己完成。购物党插件也装在那个 Chrome
              里、登录着。
            </>,
            <>
              登录好以后点这张卡片上的<b className="font-medium">恢复采集</b>，下一场就接着看商品。
            </>,
            `被拦（验证页、频控页）停 ${PC_PART_BLOCK_PAUSE_HOURS} 小时，之后的场次再试；${PC_PART_REPEAT_BLOCK_HOURS} 小时内第二次被拦就暂停，等你看过点恢复采集。登录态失效也不自动重试。`,
          ]}
        />
      </div>
    </LoginCard>
  );
}

export default async function LoginPage() {
  const db = getDb();
  const { now } = await resolveClock(db);
  const today = dayOf(now);
  const [logins, accounts] = await Promise.all([
    loadLogins(db, now),
    getPlatformAccountSummary(db),
  ]);
  const byKey = Object.fromEntries(logins.statuses.map((login) => [login.key, login]));
  const wechat = byKey.wechat!;
  const x = byKey.x!;
  const problems = logins.statuses.filter((login) => login.tone === 'bad' || login.tone === 'warn');

  return (
    <PageShell
      title="登录"
      desc="靠人登录的几个账号：微信读书供公众号文章，X 采集账号供 X 信源，京东采集账号供配件行情。登录态失效的入口带红点，从没登录过的也算"
    >
      {problems.length > 0 ? (
        <Notice tone={problems.some((login) => login.tone === 'bad') ? 'bad' : 'warn'}>
          {problems.map((login) => `${login.label}${login.word}`).join('，')}
          {problems.some((login) => logins.pcParts.some((status) => status.platform === login.key))
            ? '；停采期间配件行情没有新价格'
            : ''}
        </Notice>
      ) : null}
      <CardGrid>
        <LoginCard login={wechat}>
          <Fields
            items={[
              [
                '最近一次成功',
                wechat.lastOk ? `${stamp(wechat.lastOk, today)}（收到公众号文章）` : '还没有',
              ],
              [
                '在采公众号',
                <span key="sources">
                  <b className="font-mono font-medium tabular-nums">{logins.wechat.healthy}</b>{' '}
                  个健康，共{' '}
                  <b className="font-mono font-medium tabular-nums">{logins.wechat.sources}</b> 个
                </span>,
              ],
              [
                '自动订阅',
                accountProgress(
                  accounts.find((a) => a.platform === 'wechat'),
                  '已订阅',
                  '待订阅',
                ),
              ],
            ]}
          />
          <div className="flex flex-col gap-2">
            <SubHead>怎么处理</SubHead>
            <Steps
              steps={[
                <>
                  打开 <OutLink href={weMpRssUrl()}>we-mp-rss</OutLink>
                  ，在「微信读书管理」点「扫码授权」（不是「公众号授权」）。
                </>,
                '二维码约 55 秒就作废、界面不会提示：码出现后 50 秒内用微信扫码，并在手机上点「登录」。',
                'weread-renewal 每小时续期一次凭证，正常不会失效；失效了只能重新扫码。',
              ]}
            />
          </div>
        </LoginCard>

        <LoginCard login={x}>
          <Fields
            items={[
              ['最近一次成功', x.lastOk ? `${stamp(x.lastOk, today)}（抓到关注时间线）` : '还没有'],
              [
                '关注时间线',
                logins.x ? (
                  <Link
                    key="source"
                    href={`/sources?source=${logins.x.slug}`}
                    className="hover:underline"
                  >
                    {logins.x.name}
                  </Link>
                ) : (
                  '没有在采的关注时间线信源'
                ),
              ],
              [
                '自动关注',
                accountProgress(
                  accounts.find((a) => a.platform === 'x'),
                  '已关注',
                  '待关注',
                ),
              ],
            ]}
          />
          <div className="flex flex-col gap-2">
            <SubHead>怎么处理</SubHead>
            <Steps
              steps={[
                <>
                  用采集账号在浏览器重新登录 x.com，从 Cookie 里取 <Code>auth_token</Code>。
                </>,
                <>
                  填进运行机 <Code>.env</Code> 的 <Code>TWITTER_AUTH_TOKEN</Code>。
                </>,
                <>
                  在运行机的项目目录执行 <Code>docker compose up -d rsshub</Code> 和{' '}
                  <Code>pnpm app:up</Code>。
                </>,
              ]}
            />
          </div>
        </LoginCard>

        {logins.pcParts.map((status) => (
          <PcPartCard
            key={status.platform}
            login={byKey[status.platform]!}
            status={status}
            today={today}
          />
        ))}

        <PcPartDesktop
          url={process.env.PC_PART_DESKTOP_VNC_URL || undefined}
          busy={logins.pcParts.some((status) => status.sessionUntil !== null)}
        />
      </CardGrid>
    </PageShell>
  );
}
