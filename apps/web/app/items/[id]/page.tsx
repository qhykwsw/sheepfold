import { getItemDetail } from '@sheepfold/db';
import {
  eventPath,
  IMPORTANT_THRESHOLD,
  isFeedExcerpt,
  SOURCE_TYPE_LABELS,
} from '@sheepfold/domain';
import { ChevronRight, ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import { cache } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BodyTabs } from '@/components/body-tabs';
import { Eyebrow } from '@/components/eyebrow';
import { ImportantBadge } from '@/components/important-badge';
import { ItemTags } from '@/components/item-tags';
import { Markdown } from '@/components/markdown';
import { domainNames } from '@/lib/domains';
import { fullText } from '@/lib/flags';
import { getDb } from '@/lib/server';
import { fullTime } from '@/lib/time';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

const detailOf = cache((id: number) => getItemDetail(getDb(), id));

async function load(params: Props['params']) {
  const id = Number((await params).id);
  return Number.isInteger(id) && id > 0 ? detailOf(id) : undefined;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const item = await load(params);
  return {
    title: item?.titleZh ?? item?.title ?? '条目',
    description: item?.summaryZh ?? undefined,
    // 条目页带着别人文章的全文，不让搜索引擎收录
    robots: { index: false },
  };
}

export default async function ItemPage({ params }: Props) {
  const item = await load(params);
  if (!item || item.stage !== 'done') notFound();
  const names = await domainNames();

  const important = (item.importance ?? 0) >= IMPORTANT_THRESHOLD;
  const translated = Boolean(item.bodyZh);
  const excerpt = isFeedExcerpt(item);

  return (
    <article className="mx-auto w-full max-w-[46rem]">
      <header>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-subtle-foreground">
          <Eyebrow href="/feed">快讯</Eyebrow>
          {important ? <ImportantBadge /> : null}
          <span>
            <span className="font-medium text-foreground/85">{item.sourceName}</span> ·{' '}
            {SOURCE_TYPE_LABELS[item.sourceType]} · {item.sourceTier} 级信源
          </span>
          {item.itemDomains?.length ? (
            <span>{item.itemDomains.map((domain) => names[domain] ?? domain).join(' / ')}</span>
          ) : null}
          <ItemTags tags={item.tags} />
        </div>
        <h1 className="mt-3 text-[1.75rem] leading-[1.3] font-black text-balance md:text-[2.25rem]">
          {item.titleZh ?? item.title}
        </h1>
        {item.titleZh && item.titleZh !== item.title ? (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.title}</p>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.8125rem] text-subtle-foreground tabular-nums">
          {item.publishedAt ? <span>发布于 {fullTime(item.publishedAt)}</span> : null}
          <span>收录于 {fullTime(item.discoveredAt)}</span>
          {item.author ? <span>{item.author}</span> : null}
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-foreground underline decoration-brand-deep decoration-2 underline-offset-4 transition-colors hover:bg-brand"
          >
            阅读原文
            <ExternalLink className="size-3.5" />
          </a>
        </div>
      </header>

      {item.eventId && item.eventTitleZh && (item.eventSourceCount ?? 0) > 1 ? (
        <Link
          href={eventPath(item.eventId)}
          className="group mt-7 flex items-center gap-4 border-y py-3.5"
        >
          <span className="min-w-0 flex-1">
            <span className="text-xs text-subtle-foreground">
              所属事件 · {item.eventSourceCount} 个信源、{item.eventItemCount} 个条目
            </span>
            <span className="mt-0.5 block truncate text-[1.0625rem] font-semibold decoration-brand-deep decoration-[3px] underline-offset-4 group-hover:underline">
              {item.eventTitleZh}
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-subtle-foreground transition-colors group-hover:text-foreground" />
        </Link>
      ) : null}

      {item.summaryZh || item.keyPoints?.length ? (
        <section className="mt-8">
          <Eyebrow>摘要</Eyebrow>
          {item.summaryZh ? (
            <p className="mt-2.5 text-[1.0625rem] leading-[1.85] font-medium text-pretty md:text-lg">
              {item.summaryZh}
            </p>
          ) : null}
          {item.keyPoints?.length ? (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-[0.9375rem] leading-[1.8] marker:text-foreground">
              {item.keyPoints.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          ) : null}
          {item.importanceReason ? (
            <p className="mt-3 text-sm leading-relaxed text-subtle-foreground">
              重要度 {item.importance}：{item.importanceReason}
            </p>
          ) : null}
        </section>
      ) : null}

      {!fullText ? (
        <p className="mt-9 border-t-[3px] border-foreground pt-5 text-sm leading-relaxed text-muted-foreground">
          这个站点不展示正文。
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground underline decoration-brand-deep decoration-2 underline-offset-4 transition-colors hover:bg-brand"
          >
            去原文阅读
          </a>
        </p>
      ) : item.body ? (
        <section className="mt-9 border-t-[3px] border-foreground pt-6">
          {translated ? (
            <BodyTabs
              translated={<Markdown>{item.bodyZh!}</Markdown>}
              original={<Markdown>{item.body}</Markdown>}
            />
          ) : (
            <Markdown>{item.body}</Markdown>
          )}
          {excerpt ? (
            <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
              ……信源只给了开头这一段，原网页取不到全文。
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-foreground underline decoration-brand-deep decoration-2 underline-offset-4 transition-colors hover:bg-brand"
              >
                去原文阅读
              </a>
            </p>
          ) : null}
        </section>
      ) : null}
    </article>
  );
}
