import type { Metadata } from 'next';
import { GameDetailView, loadGameDetail } from '@/components/game-detail';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await loadGameDetail((await params).id);
  return { title: detail ? (detail.game.nameZh ?? detail.game.name) : '大厂游戏' };
}

export default async function MajorGamePage({ params }: Props) {
  return <GameDetailView id={(await params).id} column="major" />;
}
