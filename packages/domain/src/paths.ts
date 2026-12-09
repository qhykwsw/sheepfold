import type { ColumnGameKind, GameKind } from './games';

export const COLUMN_PATHS = {
  models: '/columns/models',
  competitions: '/columns/competitions',
  earnings: '/columns/earnings',
  licenses: '/columns/licenses',
  freebies: '/columns/freebies',
  indie: '/columns/indie',
  majorGames: '/columns/major-games',
  miniGames: '/columns/mini-games',
  mobileRevenue: '/columns/mobile-revenue',
  oss: '/columns/oss',
  pcParts: '/columns/pc-parts',
} as const;

export const eventPath = (id: number) => `/events/${id}`;
export const itemPath = (id: number) => `/items/${id}`;
export const topicPath = (id: number) => `/topics/${id}`;
export const earningsReportPath = (id: number) => `${COLUMN_PATHS.earnings}/${id}`;
export const licenseBatchPath = (id: number) => `${COLUMN_PATHS.licenses}/${id}`;
export const mobileGamePath = (appId: string) => `${COLUMN_PATHS.mobileRevenue}/${appId}`;
export const miniGamePath = (id: number) => `${COLUMN_PATHS.miniGames}/${id}`;
export const pcPartPath = (id: number) => `${COLUMN_PATHS.pcParts}/${id}`;

export function gameColumn(kind: GameKind | null): ColumnGameKind {
  return kind === 'major' ? 'major' : 'indie';
}

export function gamePath(game: { id: number; kind: GameKind | null }): string {
  const column = gameColumn(game.kind) === 'major' ? COLUMN_PATHS.majorGames : COLUMN_PATHS.indie;
  return `${column}/${game.id}`;
}
