import { Badge } from '@sheepfold/ui/components/badge';
import type { ColumnGameCard } from '@sheepfold/db';
import {
  GAME_STATUS_LABELS,
  gamePath,
  gameSignalText,
  type GameStatus,
  isNewlyListed,
  releaseLabel,
} from '@sheepfold/domain';
import { Sparkles } from 'lucide-react';
import Link from 'next/link';
import { GameCover } from '@/components/game-cover';
import { RankNumber } from '@/components/rank-number';
import { coverOf } from '@/lib/games';
import { relative } from '@/lib/time';

export function GameCard({ game, rank, now }: { game: ColumnGameCard; rank?: number; now: Date }) {
  const hot = game.signals.filter((s) => s.qualified);
  const href = gamePath(game);
  return (
    <article className="frame flex gap-4 p-4">
      {rank !== undefined ? (
        <RankNumber rank={rank} highlight={rank <= 3} className="shrink-0" />
      ) : null}
      <Link href={href} className="hidden shrink-0 sm:block">
        <GameCover game={coverOf(game)} className="w-40" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {isNewlyListed(game.firstListedAt, now) ? (
            <Badge className="gap-1 bg-pop text-card">
              <Sparkles />
              新上榜
            </Badge>
          ) : null}
          <Badge variant="outline">{GAME_STATUS_LABELS[game.status as GameStatus]}</Badge>
          {releaseLabel(game, now) ? <span>{releaseLabel(game, now)}</span> : null}
          {hot.map((s) => (
            <Badge key={s.signal} variant="secondary">
              {gameSignalText(s.signal, s.value)}
            </Badge>
          ))}
        </div>
        <Link href={href} className="self-start text-[1.125rem] leading-snug font-black hl">
          《{game.nameZh ?? game.name}》
          {game.nameZh ? (
            <span className="ml-1.5 text-sm font-normal text-subtle-foreground">{game.name}</span>
          ) : null}
        </Link>
        {game.blurb ? (
          <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{game.blurb}</p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {game.kind === 'major' && game.judgeReason ? `${game.judgeReason} · ` : null}
          {game.firstListedAt ? `首次上榜于 ${relative(game.firstListedAt)}` : null}
          {rank === undefined && game.lastListedAt
            ? `，最近一次在榜是 ${relative(game.lastListedAt)}`
            : null}
        </p>
      </div>
    </article>
  );
}
