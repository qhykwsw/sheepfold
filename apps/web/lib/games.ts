import { COLUMN_PATHS, type ColumnGameKind } from '@sheepfold/domain';
import type { CoverGame } from '@/components/game-cover';

export const GAME_COLUMNS: Record<ColumnGameKind, { title: string; path: string }> = {
  indie: { title: '独立游戏', path: COLUMN_PATHS.indie },
  major: { title: '大厂游戏', path: COLUMN_PATHS.majorGames },
};

// 传给客户端组件的数据会序列化进页面，整行游戏传过去会让独立游戏页多出几百 KB
export function coverOf(game: CoverGame): CoverGame {
  const { id, name, nameZh, imageUrl, imageSource } = game;
  return { id, name, nameZh, imageUrl, imageSource };
}
