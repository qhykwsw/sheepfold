import { listOpenCompetitions, listOssProjects } from '@sheepfold/db';
import {
  COLUMN_PATHS,
  compactNumber,
  COMPETITION_KIND_LABELS,
  COMPETITION_SOON_DAYS,
  OSS_CATEGORY_LABELS,
  ossCategoriesOf,
} from '@sheepfold/domain';
import { cn } from '@sheepfold/ui/lib/utils';
import { RankChange } from '@/components/rank-change';
import { loadModelRanking } from '@/lib/column-digest';
import { countdown, daysLeft } from '@/lib/competitions';
import { activeDomains } from '@/lib/domains';
import { getDb } from '@/lib/server';
import { Empty, FILL_ITEM, FILL_LIST, Panel } from './panel';

const MODEL_ROWS = 8;
const COMPETITION_ROWS = 7;
const OSS_ROWS = 7;

export async function ModelsPanel({ domain }: { domain: string }) {
  const ranking = await loadModelRanking(MODEL_ROWS);
  // 从最低分再往下留一点作零点，免得最后一名没有条
  const scores = ranking.rows.map((row) => row.score);
  const top = Math.max(...scores);
  const floor = Math.min(...scores) - (top - Math.min(...scores)) * 0.25 - 1;
  return (
    <Panel
      href={COLUMN_PATHS.models}
      domain={domain}
      title="模型排行"
      note={ranking.note}
      className="lg:col-span-7"
    >
      {ranking.rows.length === 0 ? (
        <Empty>榜单数据还在获取中</Empty>
      ) : (
        <ol className={FILL_LIST}>
          {ranking.rows.map((row, index) => (
            <li
              key={row.key}
              className={cn(
                FILL_ITEM,
                'min-h-7 grid-cols-[1.25rem_minmax(0,1fr)_3rem_2rem] items-center gap-3 text-sm sm:grid-cols-[1.25rem_12rem_minmax(0,1fr)_3rem_2rem]',
              )}
            >
              <span className="font-bold text-subtle-foreground tabular-nums">{index + 1}</span>
              <span className="truncate font-medium">
                {row.name}
                {row.maker ? (
                  <span className="ml-2 text-xs font-normal text-subtle-foreground">
                    {row.maker}
                  </span>
                ) : null}
              </span>
              <span className="hidden h-[9px] overflow-hidden rounded-full bg-border sm:block">
                <span
                  className={cn(
                    'block h-full rounded-full',
                    index === 0 ? 'bg-foreground' : 'bg-foreground/45',
                  )}
                  style={{ width: `${((row.score - floor) / (top - floor)) * 100}%` }}
                />
              </span>
              <span className="text-right font-semibold tabular-nums">{row.text}</span>
              <RankChange
                compact
                rank={row.rank}
                previousRank={row.previousRank}
                className="text-right text-xs tabular-nums"
              />
            </li>
          ))}
        </ol>
      )}
      {ranking.source === 'aa' && ranking.arenaLeader ? (
        <p className="mt-3 text-xs text-subtle-foreground">
          LMArena 文本榜第一：{ranking.arenaLeader}
        </p>
      ) : null}
    </Panel>
  );
}

export async function CompetitionsPanel({ domain }: { domain: string }) {
  const now = new Date();
  const competitions = await listOpenCompetitions(getDb(), now);
  const closing = competitions.filter(
    (competition) => daysLeft(competition, now) <= COMPETITION_SOON_DAYS,
  ).length;
  return (
    <Panel
      href={COLUMN_PATHS.competitions}
      domain={domain}
      title="AI 比赛"
      note={`还能参加的 ${competitions.length} 个，两周内截止 ${closing} 个`}
      className="lg:col-span-5"
    >
      {competitions.length === 0 ? (
        <Empty>比赛还在收录中</Empty>
      ) : (
        <ul className={cn(FILL_LIST, 'divide-y')}>
          {competitions.slice(0, COMPETITION_ROWS).map((competition) => {
            const days = daysLeft(competition, now);
            return (
              <li
                key={competition.id}
                className={cn(
                  FILL_ITEM,
                  'grid-cols-[3.5rem_minmax(0,1fr)_auto] items-baseline gap-3 py-[7px] text-sm',
                )}
              >
                <span
                  className={cn(
                    'text-xs font-semibold tabular-nums',
                    days <= 3 ? 'text-destructive' : 'text-muted-foreground',
                  )}
                >
                  {countdown(days)}
                </span>
                <span className="truncate">
                  <span className="font-medium">{competition.name}</span>
                  <span className="ml-2 text-xs text-subtle-foreground">
                    {COMPETITION_KIND_LABELS[competition.kind]}
                  </span>
                </span>
                <span className="text-xs font-semibold tabular-nums">
                  {competition.prize ?? ''}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

export async function OssPanel({ domain }: { domain: string }) {
  const categories = (await activeDomains()).flatMap((d) => ossCategoriesOf(d.slug));
  const projects = await listOssProjects(getDb(), {
    categories,
    sort: 'growth',
    limit: OSS_ROWS,
    now: new Date(),
  });
  return (
    <Panel
      href={COLUMN_PATHS.oss}
      domain={domain}
      title="开源项目"
      note="GitHub · 近 7 天新增星数"
      className="lg:col-span-7"
    >
      {projects.length === 0 ? (
        <Empty>项目还在收录中</Empty>
      ) : (
        <ol className={cn(FILL_LIST, 'divide-y')}>
          {projects.map((project, index) => (
            <li
              key={project.id}
              className={cn(
                FILL_ITEM,
                'grid-cols-[1.25rem_minmax(0,1fr)_auto] items-baseline gap-3 py-[7px] text-sm',
              )}
            >
              <span className="font-bold text-subtle-foreground tabular-nums">{index + 1}</span>
              <span className="truncate">
                <span className="font-medium">{project.fullName.split('/')[1]}</span>
                {project.category ? (
                  <span className="ml-2 text-xs text-subtle-foreground">
                    {OSS_CATEGORY_LABELS[project.category]}
                  </span>
                ) : null}
                {project.descriptionZh ? (
                  <span className="ml-2 text-xs text-muted-foreground">
                    {project.descriptionZh}
                  </span>
                ) : null}
              </span>
              <span className="text-xs font-semibold text-rise tabular-nums">
                +{compactNumber(project.growth ?? 0)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
