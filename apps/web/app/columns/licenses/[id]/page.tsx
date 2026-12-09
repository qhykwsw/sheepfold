import { COLUMN_PATHS } from '@sheepfold/domain';
import { getCalendarEntry } from '@sheepfold/db';
import { ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { LicenseGamesTable, type LicenseGame } from '@/components/license-games-table';
import { getDb } from '@/lib/server';
import { Eyebrow } from '@/components/eyebrow';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

const entryOf = cache((id: number) => getCalendarEntry(getDb(), id));

async function load(params: Props['params']) {
  const id = Number((await params).id);
  const entry = Number.isInteger(id) && id > 0 ? await entryOf(id) : undefined;
  return entry?.kind === 'license_batch' ? entry : undefined;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await load(params))?.title ?? '版号' };
}

export default async function LicenseBatchPage({ params }: Props) {
  const batch = await load(params);
  if (!batch) notFound();
  const games = (batch.detail.games ?? []) as LicenseGame[];
  return (
    <div className="flex flex-col gap-8">
      <header>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-subtle-foreground">
          <Eyebrow href={COLUMN_PATHS.licenses}>版号</Eyebrow>
          <span>{batch.subject}</span>
          <span className="tabular-nums">{batch.date} 公示</span>
        </div>
        <h1 className="mt-3 mb-3 text-[1.75rem] leading-[1.3] font-black md:text-[2.25rem]">
          {batch.title}
        </h1>
        {batch.url ? (
          <a
            href={batch.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm underline decoration-brand-deep decoration-2 underline-offset-4 transition-colors hover:bg-brand"
          >
            国家新闻出版署原文
            <ExternalLink className="size-3.5" />
          </a>
        ) : null}
      </header>
      <LicenseGamesTable games={games} />
    </div>
  );
}
