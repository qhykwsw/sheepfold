import { Badge } from '@sheepfold/ui/components/badge';
import { Button } from '@sheepfold/ui/components/button';
import { getGameDetail } from '@sheepfold/db';
import {
  eventPath,
  GAME_SIGNAL_LABELS,
  GAME_STATUS_LABELS,
  GAME_WINDOW_DAYS,
  gameColumn,
  gamePath,
  gameSignalThresholds,
  type GameStatus,
  isNewlyListed,
  itemPath,
  releaseLabel,
} from '@sheepfold/domain';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { Eyebrow } from '@/components/eyebrow';
import { GameFollowersChart, GamePlayersChart } from '@/components/game-charts';
import { GameCover } from '@/components/game-cover';
import { SectionHeading } from '@/components/section-heading';
import { coverOf, GAME_COLUMNS } from '@/lib/games';
import { getDb } from '@/lib/server';
import { fullTime, relative } from '@/lib/time';
import type { ColumnGameKind } from '@sheepfold/domain';

export const loadGameDetail = cache(async (id: string) => {
  const gameId = Number(id);
  if (!Number.isInteger(gameId) || gameId <= 0) return undefined;
  return getGameDetail(getDb(), gameId, new Date());
});

const SIGNAL_UNITS = {
  players: `最近 ${GAME_WINDOW_DAYS} 天峰值同时在线（本体加 Demo）`,
  followers: `最近 ${GAME_WINDOW_DAYS} 天关注新增`,
  bilibili: `B 站按播放量搜出的前 20 条相关视频里，最近 ${GAME_WINDOW_DAYS} 天发布的总播放`,
  media: `最近 ${GAME_WINDOW_DAYS} 天以它为主角报道的媒体`,
} as const;

export async function GameDetailView({ id, column }: { id: string; column: ColumnGameKind }) {
  const detail = await loadGameDetail(id);
  if (!detail) notFound();
  const { game, samples, mentions } = detail;
  if (gameColumn(game.kind) !== column) redirect(gamePath(game));
  const now = new Date();
  const thresholds = gameSignalThresholds(column);
  const players = samples
    .filter((s) => s.metric === 'players')
    .map((s) => ({ at: s.at.toISOString(), value: s.value }));
  const followers = samples
    .filter((s) => s.metric === 'followers')
    .map((s) => ({ at: s.at.toISOString(), value: s.value }));
  const bilibiliSearched = samples.some((s) => s.metric === 'bilibili');
  const unsampled = (signal: string) =>
    (signal === 'players' && players.length === 0) ||
    (signal === 'followers' && followers.length < 2) ||
    (signal === 'bilibili' && !bilibiliSearched);
  const release = releaseLabel(game, now) ?? game.releaseDate;
  const signals = game.signals.filter((s) => thresholds[s.signal] !== undefined);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Eyebrow href={GAME_COLUMNS[column].path}>{GAME_COLUMNS[column].title}</Eyebrow>
      </div>

      <header className="flex flex-col gap-4 sm:flex-row">
        <figure className="w-full shrink-0 sm:w-96">
          <GameCover game={coverOf(game)} size="lg" className="w-full rounded-sm" />
          {game.imageSource === 'rawg' ? (
            <figcaption className="mt-1 text-[11px] text-subtle-foreground">
              图片来自{' '}
              <a
                href="https://rawg.io/"
                target="_blank"
                rel="noreferrer"
                className="underline-offset-4 hover:text-foreground hover:underline"
              >
                RAWG
              </a>
            </figcaption>
          ) : game.imageSource === 'taptap' ? (
            <figcaption className="mt-1 text-[11px] text-subtle-foreground">
              图片来自 TapTap
            </figcaption>
          ) : null}
        </figure>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {game.listed && isNewlyListed(game.firstListedAt, now) ? <Badge>新上榜</Badge> : null}
            <Badge variant="outline">{GAME_STATUS_LABELS[game.status as GameStatus]}</Badge>
            {game.listed ? (
              <Badge variant="secondary">当前热点</Badge>
            ) : game.lastListedAt ? (
              <Badge variant="secondary">{relative(game.lastListedAt)}在榜</Badge>
            ) : null}
          </div>
          <h1 className="text-[1.75rem] leading-[1.3] font-black md:text-[2.25rem]">
            《{game.nameZh ?? game.name}》
          </h1>
          {game.nameZh ? <p className="text-sm text-muted-foreground">{game.name}</p> : null}
          {game.blurb ? <p className="leading-relaxed">{game.blurb}</p> : null}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <dt>开发</dt>
            <dd>{game.developers.join('、') || '未知'}</dd>
            <dt>发行</dt>
            <dd>{game.publishers.join('、') || '未知'}</dd>
            {game.kind === 'major' && game.judgeReason ? (
              <>
                <dt>大厂</dt>
                <dd>{game.judgeReason}</dd>
              </>
            ) : null}
            {release ? (
              <>
                <dt>发售</dt>
                <dd>{release}</dd>
              </>
            ) : null}
            {game.firstListedAt ? (
              <>
                <dt>首次上榜</dt>
                <dd>{fullTime(game.firstListedAt)}</dd>
              </>
            ) : null}
          </dl>
          {game.steamAppId ? (
            <Button size="sm" variant="outline" asChild className="self-start">
              <a
                href={`https://store.steampowered.com/app/${game.steamAppId}/`}
                target="_blank"
                rel="noreferrer"
              >
                Steam 商店页
                <ExternalLink />
              </a>
            </Button>
          ) : null}
        </div>
      </header>

      <section className="border-y py-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {signals.map((s) => (
            <div key={s.signal} className="flex flex-col gap-1">
              <dt className="text-xs text-muted-foreground">{GAME_SIGNAL_LABELS[s.signal]}</dt>
              <dd
                className={`text-xl font-semibold tabular-nums ${s.qualified ? '' : 'text-muted-foreground'}`}
              >
                {unsampled(s.signal) ? '—' : s.value.toLocaleString()}
              </dd>
              <dd className="text-xs text-muted-foreground">
                {unsampled(s.signal) ? '还在采样' : SIGNAL_UNITS[s.signal]}
              </dd>
            </div>
          ))}
        </dl>
        {signals.length === 0 ? (
          <p className="text-sm text-muted-foreground">还没有评估过。</p>
        ) : null}
      </section>

      {players.length > 1 ? (
        <section>
          <SectionHeading title="同时在线（近 14 天）" />
          <div className="pt-4">
            <GamePlayersChart data={players} />
          </div>
        </section>
      ) : null}
      {followers.length > 1 ? (
        <section>
          <SectionHeading title="Steam 关注数（近 14 天）" />
          <div className="pt-4">
            <GameFollowersChart data={followers} />
          </div>
        </section>
      ) : null}

      <section>
        <SectionHeading title="相关报道和视频" />
        {mentions.length === 0 ? (
          <p className="text-sm text-muted-foreground">还没有收录到提到它的条目。</p>
        ) : (
          <ul className="frame mt-4 px-5 [&>*+*]:rule-dots">
            {mentions.map((m) => (
              <li key={m.id} className="flex flex-col gap-0.5 py-3">
                <Link
                  href={itemPath(m.id)}
                  className="text-[1.0625rem] leading-snug font-semibold hl"
                >
                  {m.title}
                </Link>
                <span className="text-xs text-muted-foreground">
                  {m.sourceName} · {fullTime(new Date(m.at))}
                  {m.sourceType === 'media' && m.counted === false
                    ? ' · 顺带提到，不计入媒体数'
                    : ''}
                  {m.eventId ? (
                    <>
                      {' · '}
                      <Link href={eventPath(m.eventId)} className="hover:underline">
                        所属事件
                      </Link>
                    </>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
