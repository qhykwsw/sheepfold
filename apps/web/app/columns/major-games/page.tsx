import type { Metadata } from 'next';
import { GameColumn } from '@/components/game-column';

export const metadata: Metadata = { title: '大厂游戏' };
export const dynamic = 'force-dynamic';

export default async function MajorGamesPage({
  searchParams,
}: {
  searchParams: Promise<{ within?: string; new?: string }>;
}) {
  return (
    <GameColumn
      kind="major"
      params={await searchParams}
      description="最近讨论度高的大厂游戏"
      empty="现在还没有达到标准的大厂游戏。"
    />
  );
}
