const STALE_WHILE_REVALIDATE_SECONDS = 3600;

export const CACHEABLE_PAGES = '/((?!_next/|search(?:/|$)|opengraph-image|.*\\.\\w+$).*)';

interface HeaderRule {
  source: string;
  missing: { type: 'header'; key: string }[];
  headers: { key: string; value: string }[];
}

// 带 rsc 头的请求不缓存：_rsc 对不上时 Next.js 回不带 Vary 的 307，缓存下来会把之后的站内跳转一直转走
export function pageCacheHeaders(seconds: string | undefined): HeaderRule[] {
  const maxAge = Math.floor(Number(seconds));
  if (!Number.isFinite(maxAge) || maxAge <= 0) return [];
  return [
    {
      source: CACHEABLE_PAGES,
      missing: [{ type: 'header', key: 'rsc' }],
      headers: [
        {
          key: 'CDN-Cache-Control',
          value: `public, s-maxage=${maxAge}, stale-while-revalidate=${STALE_WHILE_REVALIDATE_SECONDS}`,
        },
      ],
    },
  ];
}
