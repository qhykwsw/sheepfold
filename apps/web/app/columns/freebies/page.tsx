import { Badge } from '@sheepfold/ui/components/badge';
import { Button } from '@sheepfold/ui/components/button';
import { Card, CardContent } from '@sheepfold/ui/components/card';
import { listGiveaways, type GiveawayRow } from '@sheepfold/db';
import { ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import { fullTime, relative } from '@/lib/time';
import { getDb } from '@/lib/server';
import { PageHeader } from '@/components/page-header';
import { SectionHeading } from '@/components/section-heading';

export const metadata: Metadata = { title: '喜加一' };
export const dynamic = 'force-dynamic';

function GiveawayCard({ giveaway, upcoming }: { giveaway: GiveawayRow; upcoming?: boolean }) {
  return (
    <Card className="frame gap-4 overflow-hidden rounded-[20px] pt-0 ring-0">
      {giveaway.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={giveaway.imageUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="aspect-[16/9] w-full border-b-[2.5px] border-foreground object-cover"
        />
      ) : null}
      <CardContent className="flex flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {giveaway.platforms.split(',').map((platform) => (
            <Badge key={platform} variant="outline">
              {platform.trim()}
            </Badge>
          ))}
        </div>
        <h3 className="leading-snug font-bold">{giveaway.title}</h3>
        <div className="flex items-center gap-2 text-sm">
          {giveaway.worth ? (
            <span className="text-muted-foreground line-through">{giveaway.worth}</span>
          ) : null}
          <span className="rounded-md bg-brand px-1.5 py-px text-xs font-bold text-foreground">
            免费
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {upcoming && giveaway.startsAt
            ? `${fullTime(giveaway.startsAt)} 开始`
            : giveaway.endsAt
              ? `${relative(giveaway.endsAt)}截止（${fullTime(giveaway.endsAt)}）`
              : '截止时间未公布'}
        </p>
        {upcoming ? null : (
          <Button
            size="sm"
            asChild
            className="press mt-auto self-start rounded-full border-2 border-foreground [--hard:2px] shadow-[2px_2px_0_var(--foreground)]"
          >
            <a href={giveaway.url} target="_blank" rel="noreferrer">
              去领取
              <ExternalLink />
            </a>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export default async function FreebiesPage() {
  const { active, upcoming } = await listGiveaways(getDb(), new Date());
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={{ href: '/columns', label: '专栏' }}
        title="喜加一"
        description={<>正在限时免费领取的游戏</>}
      />

      {active.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">现在没有进行中的限免。</p>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {active.map((giveaway) => (
            <GiveawayCard key={giveaway.id} giveaway={giveaway} />
          ))}
        </div>
      )}

      {upcoming.length > 0 ? (
        <>
          <SectionHeading title="即将免费" />
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {upcoming.map((giveaway) => (
              <GiveawayCard key={giveaway.id} giveaway={giveaway} upcoming />
            ))}
          </div>
        </>
      ) : null}

      <p className="text-xs text-muted-foreground">
        数据来自 Epic 游戏商城和 GamerPower，其他平台的限免以 GamerPower 收录为准
      </p>
    </div>
  );
}
