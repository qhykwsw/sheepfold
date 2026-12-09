import { Badge } from '@sheepfold/ui/components/badge';
import { listOssProjects, type OssProjectCard } from '@sheepfold/db';
import {
  compactNumber,
  OSS_CATEGORY_LABELS,
  ossCategoriesOf,
  type OssCategory,
} from '@sheepfold/domain';
import { ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/page-header';
import { QueryTabs } from '@/components/query-tabs';
import { SectionHeading } from '@/components/section-heading';
import { activeDomains } from '@/lib/domains';
import { createdMonth, isNewProject } from '@/lib/oss';
import { getDb } from '@/lib/server';
import { relative } from '@/lib/time';

export const metadata: Metadata = { title: '开源项目' };
export const dynamic = 'force-dynamic';

const LIMIT = 50;

const SORT_OPTIONS = [
  { value: 'growth', label: '近 7 天新增星' },
  { value: 'stars', label: '总星数' },
];

function ProjectRow({
  project,
  rank,
  sort,
  showCategory,
  now,
}: {
  project: OssProjectCard;
  rank: number;
  sort: 'growth' | 'stars';
  showCategory: boolean;
  now: Date;
}) {
  const [owner, name] = project.fullName.split('/');
  const growth = project.growth;
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)_auto] gap-x-4 py-4">
      <span className="pt-0.5 text-sm font-bold text-subtle-foreground tabular-nums">{rank}</span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="min-w-0 text-[1.0625rem] leading-snug break-all">
            <a
              href={`https://github.com/${project.fullName}`}
              target="_blank"
              rel="noreferrer"
              className="hl"
            >
              <span className="text-muted-foreground">{owner}/</span>
              <span className="font-bold">{name}</span>
            </a>
            <ExternalLink className="ml-1 inline size-3 align-baseline text-subtle-foreground" />
          </h3>
          {isNewProject(project.repoCreatedAt, now) ? <Badge>新项目</Badge> : null}
        </div>
        {project.descriptionZh || project.description ? (
          <p className="mt-1 text-[0.90625rem] leading-[1.75] text-muted-foreground">
            {project.descriptionZh ?? project.description}
          </p>
        ) : null}
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-subtle-foreground">
          {showCategory && project.category ? (
            <span>{OSS_CATEGORY_LABELS[project.category]}</span>
          ) : null}
          {project.language ? <span>{project.language}</span> : null}
          <span>创建于 {createdMonth(project.repoCreatedAt)}</span>
          {project.pushedAt ? <span>最近提交 {relative(project.pushedAt)}</span> : null}
        </p>
      </div>
      <div className="text-right tabular-nums">
        {sort === 'growth' ? (
          <>
            <p className="text-sm font-semibold text-rise">+{compactNumber(growth ?? 0)}</p>
            <p className="text-xs text-subtle-foreground">共 {compactNumber(project.stars)}</p>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold">{compactNumber(project.stars)}</p>
            {growth !== null ? (
              <p className="text-xs text-subtle-foreground">7 天 +{compactNumber(growth)}</p>
            ) : null}
          </>
        )}
      </div>
    </li>
  );
}

export default async function OssPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string; c?: string; sort?: string }>;
}) {
  const now = new Date();
  const [params, domains] = await Promise.all([searchParams, activeDomains()]);
  const groups = domains
    .map((domain) => ({ ...domain, categories: ossCategoriesOf(domain.slug) }))
    .filter((group) => group.categories.length > 0);
  const group = groups.find((item) => item.slug === params.d) ?? groups[0];
  const category = group?.categories.find((item) => item === params.c) as OssCategory | undefined;
  const sort = params.sort === 'stars' ? 'stars' : 'growth';
  const projects = group
    ? await listOssProjects(getDb(), {
        categories: category ? [category] : group.categories,
        sort,
        limit: LIMIT,
        now,
      })
    : [];

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        eyebrow={{ href: '/columns', label: '专栏' }}
        title="开源项目"
        description={<>AI 和游戏相关的热门开源项目</>}
      />

      {!group ? (
        <p className="py-16 text-center text-sm text-muted-foreground">没有在用的领域。</p>
      ) : (
        <section>
          <SectionHeading size="lg" title={category ? OSS_CATEGORY_LABELS[category] : '全部类别'} />
          <div className="flex flex-col gap-2 pt-4">
            <Suspense>
              {groups.length > 1 ? (
                <QueryTabs
                  param="d"
                  options={groups.map((item) => ({ value: item.slug, label: item.name }))}
                  defaultValue={groups[0]!.slug}
                  resets={['c']}
                />
              ) : null}
              <QueryTabs
                param="c"
                options={[
                  { value: 'all', label: '全部' },
                  ...group.categories.map((item) => ({
                    value: item,
                    label: OSS_CATEGORY_LABELS[item],
                  })),
                ]}
                defaultValue="all"
              />
              <QueryTabs param="sort" options={SORT_OPTIONS} defaultValue="growth" />
            </Suspense>
          </div>
          <ul className="frame mt-4 px-5 [&>*+*]:rule-dots">
            {projects.map((project, index) => (
              <ProjectRow
                key={project.id}
                project={project}
                rank={index + 1}
                sort={sort}
                showCategory={!category}
                now={now}
              />
            ))}
            {projects.length === 0 ? (
              <li className="py-10 text-center text-sm text-muted-foreground">
                项目还在收录中，每天早上更新一次。
              </li>
            ) : null}
          </ul>
        </section>
      )}
    </div>
  );
}
