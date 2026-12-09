import type { Metadata } from 'next';
import { GameColumn } from '@/components/game-column';

export const metadata: Metadata = { title: '独立游戏' };
export const dynamic = 'force-dynamic';

export default async function IndiePage({
  searchParams,
}: {
  searchParams: Promise<{ within?: string; new?: string }>;
}) {
  return (
    <GameColumn
      kind="indie"
      params={await searchParams}
      description="最近讨论度高的独立游戏"
      empty="现在还没有达到标准的独立游戏。"
    />
  );
}
