import { Button } from '@sheepfold/ui/components/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@sheepfold/ui/components/table';
import { cn } from '@sheepfold/ui/lib/utils';
import {
  getPcPartPlatformStatuses,
  listPcPartModels,
  listPcPartRequests,
  listRecentPcPartChecks,
  type PcPartPlatformStatus,
} from '@sheepfold/db';
import {
  PC_PART_BROWSE_PAGES,
  PC_PART_BROWSE_SLOTS,
  PC_PART_CATEGORY_LABELS,
  PC_PART_DAILY_PAGE_LIMIT,
  PC_PART_LISTINGS_PER_PLATFORM,
  PC_PART_MODEL_LIMIT,
  PC_PART_PLATFORM_LABELS,
  PC_PART_PLATFORMS,
  PC_PART_SESSION_SEARCH_LIMIT,
  PC_PART_STALE_DAYS,
  PC_PART_TIER_LABELS,
  shanghaiDay,
  shiftDay,
} from '@sheepfold/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CardGrid, PageShell } from '@/components/console/page-shell';
import { Notice } from '@/components/console/notice';
import { Empty, Fields, Panel, PanelHead } from '@/components/console/panel';
import { Pill, toneOf } from '@/components/console/pill';
import { PcPartResumeButton, PcPartVisibleSwitch } from '@/components/pc-part-actions';
import { RelativeTime } from '@/components/status';
import { dayOf, md, stamp } from '@/lib/format';
import { pcPartLogin } from '@/lib/logins';
import { getDb } from '@/lib/server';

export const metadata: Metadata = { title: '配件行情' };
export const dynamic = 'force-dynamic';

const RECENT_CHECKS = 30;
const RECENT_REQUESTS = 20;

const REQUEST_STATUS = {
  pending: { word: '排着', tone: 'outline' },
  done: { word: '办完', tone: 'ok' },
  failed: { word: '没办成', tone: 'warn' },
} as const;

function PlatformCard({ status }: { status: PcPartPlatformStatus }) {
  const login = pcPartLogin(status);
  return (
    <Panel className="col-span-12">
      <PanelHead
        title={PC_PART_PLATFORM_LABELS[status.platform]}
        sub={login.text}
        right={<Pill tone={toneOf(login.tone)}>{login.word}</Pill>}
      />
      <Fields
        className="mt-3.5 md:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)]"
        items={[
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
          [
            '连续读不到价格',
            <span key="failures" className={cn(status.failures > 0 && 'text-warn')}>
              <span className="font-mono tabular-nums">{status.failures}</span> 次
            </span>,
          ],
          ['最近开场', <RelativeTime key="session" date={status.sessionStartedAt} />],
          ['最近开页', <RelativeTime key="attempted" date={status.attemptedAt} />],
          ['最近成功', <RelativeTime key="success" date={status.lastSuccessAt} />],
        ]}
      />
      {status.state !== 'ok' ? (
        <div className="mt-3.5 rule-dots pt-3.5">
          <PcPartResumeButton platform={status.platform} />
        </div>
      ) : null}
    </Panel>
  );
}

export default async function PcPartsAdminPage() {
  const db = getDb();
  const now = new Date();
  const [statuses, models, checks, requests] = await Promise.all([
    getPcPartPlatformStatuses(db, now),
    listPcPartModels(db, { includeHidden: true }),
    listRecentPcPartChecks(db, RECENT_CHECKS),
    listPcPartRequests(db, { limit: RECENT_REQUESTS }),
  ]);
  const active = models.filter((model) => model.status === 'active' && !model.hidden);
  const retired = models.filter((model) => model.status === 'retired' && !model.hidden);
  const hidden = models.filter((model) => model.hidden);
  const staleBefore = shiftDay(shanghaiDay(now), -PC_PART_STALE_DAYS);
  const today = dayOf(now);
  const stopped = statuses
    .map(pcPartLogin)
    .filter((login) => login.tone === 'bad' || login.tone === 'warn');

  return (
    <PageShell
      title="配件行情"
      desc={`在采 ${active.length} 个型号（上限 ${PC_PART_MODEL_LIMIT}），已停采 ${retired.length} 个，已隐藏 ${hidden.length} 个。截图式采价每天 ${PC_PART_BROWSE_SLOTS.length} 场，每场最多开 ${PC_PART_BROWSE_PAGES} 页、在京东搜 ${PC_PART_SESSION_SEARCH_LIMIT} 次，每天最多 ${PC_PART_DAILY_PAGE_LIMIT} 页；缺商品的型号由 agent 排收录和按型号站内搜索的请求，之后的场次里办，周日另外维护型号。登录、短信和滑块验证由人在登录页的「采价桌面」里完成`}
    >
      {stopped.length > 0 ? (
        <Notice
          tone={stopped.some((login) => login.tone === 'bad') ? 'bad' : 'warn'}
          action={
            <Button asChild size="sm" variant="outline" className="bg-card">
              <Link href={`/login#${stopped[0]!.key}`}>去登录页处理</Link>
            </Button>
          }
        >
          {stopped.map((login) => `${login.label}${login.word}：${login.text}`).join('；')}
        </Notice>
      ) : null}
      <CardGrid>
        {statuses.map((status) => (
          <PlatformCard key={status.platform} status={status} />
        ))}

        <Panel flush className="col-span-12 overflow-hidden">
          <PanelHead
            className="px-5 pt-[18px] pb-3 max-md:px-4"
            title="型号"
            sub={`每个型号在每个平台跟 ${PC_PART_LISTINGS_PER_PLATFORM} 款商品（京东自营里，品牌的自营旗舰店优先，再挑卖得最多的）；在采的型号某个平台一款都没有、或者超过 ${PC_PART_STALE_DAYS} 天没采到有货的价格时标黄。关掉右边的开关就从前台隐藏、不再采价，agent 也不会再把它加回来`}
          />
          {models.length === 0 ? (
            <Empty>还没有收录型号</Empty>
          ) : (
            <>
              <Table className="max-md:hidden">
                <TableHeader>
                  <TableRow className="hover:bg-transparent [&>th]:h-9 [&>th]:text-xs [&>th]:font-medium [&>th]:text-muted-foreground">
                    <TableHead className="pl-5">品类</TableHead>
                    <TableHead>档位</TableHead>
                    <TableHead>型号</TableHead>
                    <TableHead>状态</TableHead>
                    {PC_PART_PLATFORMS.map((platform) => (
                      <TableHead key={platform} className="text-right">
                        {PC_PART_PLATFORM_LABELS[platform]}
                      </TableHead>
                    ))}
                    <TableHead>最近采到价格</TableHead>
                    <TableHead className="pr-5 text-right">显示</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {models.map((model) => {
                    const watched = model.status === 'active' && !model.hidden;
                    const stale =
                      watched && (!model.lastPricedOn || model.lastPricedOn < staleBefore);
                    return (
                      <TableRow
                        key={model.id}
                        className={cn('[&>td]:py-2', model.hidden && 'opacity-50')}
                      >
                        <TableCell className="pl-5">
                          {PC_PART_CATEGORY_LABELS[model.category]}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {PC_PART_TIER_LABELS[model.tier]}
                        </TableCell>
                        <TableCell className="max-w-md whitespace-normal">
                          <span className="font-medium">{model.name}</span>
                          {model.aliases.length > 0 ? (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {model.aliases.join('、')}
                            </p>
                          ) : null}
                          {model.note ? (
                            <p className="mt-0.5 text-xs text-muted-foreground">{model.note}</p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          {model.hidden ? (
                            <Pill>已隐藏</Pill>
                          ) : model.status === 'active' ? (
                            <Pill tone="outline">在采</Pill>
                          ) : (
                            <Pill>已停采</Pill>
                          )}
                        </TableCell>
                        {PC_PART_PLATFORMS.map((platform) => (
                          <TableCell
                            key={platform}
                            className={cn(
                              'text-right',
                              watched && model.listings[platform] === 0 && 'text-warn',
                            )}
                          >
                            <span className="font-mono tabular-nums">
                              {model.listings[platform]}
                            </span>{' '}
                            款
                          </TableCell>
                        ))}
                        <TableCell className={cn('font-mono tabular-nums', stale && 'text-warn')}>
                          {model.lastPricedOn ?? '—'}
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          <PcPartVisibleSwitch
                            id={model.id}
                            name={model.name}
                            hidden={model.hidden}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <ul className="[&>li]:rule-dots md:hidden">
                {models.map((model) => {
                  const watched = model.status === 'active' && !model.hidden;
                  const stale =
                    watched && (!model.lastPricedOn || model.lastPricedOn < staleBefore);
                  return (
                    <li
                      key={model.id}
                      className={cn('flex gap-3 px-3 py-2.5', model.hidden && 'opacity-50')}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{model.name}</p>
                        <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                          <span>
                            {PC_PART_CATEGORY_LABELS[model.category]}，
                            {PC_PART_TIER_LABELS[model.tier]}
                          </span>
                          <span>
                            {model.hidden
                              ? '已隐藏'
                              : model.status === 'active'
                                ? '在采'
                                : '已停采'}
                          </span>
                          {PC_PART_PLATFORMS.map((platform) => (
                            <span
                              key={platform}
                              className={cn(
                                watched && model.listings[platform] === 0 && 'text-warn',
                              )}
                            >
                              {PC_PART_PLATFORM_LABELS[platform]} {model.listings[platform]} 款
                            </span>
                          ))}
                          <span className={cn(stale && 'text-warn')}>
                            {model.lastPricedOn
                              ? `${md(model.lastPricedOn)} 采到价格`
                              : '还没采到价格'}
                          </span>
                        </p>
                      </div>
                      <PcPartVisibleSwitch id={model.id} name={model.name} hidden={model.hidden} />
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </Panel>

        <Panel flush className="col-span-12 overflow-hidden">
          <PanelHead
            className="px-5 pt-[18px] pb-3 max-md:px-4"
            title="最近开页的商品"
            sub={`最近 ${RECENT_CHECKS} 次`}
          />
          {checks.length === 0 ? (
            <Empty>还没有开过商品页</Empty>
          ) : (
            <ul className="[&>li]:rule-dots">
              {checks.map((check) => (
                <li
                  key={check.id}
                  className="grid grid-cols-[6.5rem_3rem_minmax(0,12rem)_minmax(0,1fr)_auto] items-baseline gap-x-3 px-5 py-2 text-[13px] max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-0.5 max-md:px-3"
                >
                  <span className="font-mono text-xs text-muted-foreground tabular-nums max-md:order-2">
                    {check.checkedAt ? stamp(check.checkedAt, today) : '—'}
                  </span>
                  <span className="text-muted-foreground max-md:hidden">
                    {PC_PART_PLATFORM_LABELS[check.platform]}
                  </span>
                  <span className="truncate font-medium max-md:order-1">
                    <span className="font-normal text-muted-foreground md:hidden">
                      {PC_PART_PLATFORM_LABELS[check.platform]}{' '}
                    </span>
                    {check.modelName}
                  </span>
                  <span
                    className="truncate text-muted-foreground max-md:order-3 max-md:col-span-2"
                    title={check.title}
                  >
                    {check.title}
                  </span>
                  <span className="text-xs max-md:order-4 max-md:col-span-2">
                    {check.status === 'removed' ? (
                      <span className="text-warn">不再跟：{check.removedReason ?? '—'}</span>
                    ) : (
                      <span className="text-subtle-foreground">在跟</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel flush className="col-span-12 overflow-hidden">
          <PanelHead
            className="px-5 pt-[18px] pb-3 max-md:px-4"
            title="agent 排的请求"
            sub={`站内搜索和收录商品排成请求，在下一场采集里先办；最近 ${RECENT_REQUESTS} 个`}
          />
          {requests.length === 0 ? (
            <Empty>还没有排过请求</Empty>
          ) : (
            <ul className="[&>li]:rule-dots">
              {requests.map((request) => (
                <li
                  key={request.id}
                  className="flex flex-col gap-1 px-5 py-2.5 text-[13px] max-md:px-3"
                >
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <Pill tone={REQUEST_STATUS[request.status].tone}>
                      {REQUEST_STATUS[request.status].word}
                    </Pill>
                    <span className="font-medium">
                      {request.kind === 'search'
                        ? `站内搜索「${request.query}」`
                        : `收录到型号 #${request.modelId ?? '—'}`}
                    </span>
                    {request.kind === 'track' ? (
                      <a
                        href={request.query}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate text-muted-foreground hover:underline"
                      >
                        {request.query}
                      </a>
                    ) : null}
                    <span className="ml-auto font-mono text-xs text-muted-foreground tabular-nums">
                      {stamp(request.doneAt ?? request.createdAt, today)}
                    </span>
                  </div>
                  {request.result ? (
                    <p className="line-clamp-3 text-xs whitespace-pre-line text-muted-foreground">
                      {request.result}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </CardGrid>
    </PageShell>
  );
}
