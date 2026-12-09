import { describe, expect, it } from 'vitest';
import { CACHEABLE_PAGES, pageCacheHeaders } from '../lib/page-cache';

describe('页面缓存头', () => {
  it('没设秒数或不是正数时不加任何头', () => {
    for (const value of [undefined, '', '0', '-5', 'abc']) {
      expect(pageCacheHeaders(value)).toEqual([]);
    }
  });

  it('设了秒数就给 CDN 一个缓存头，浏览器的缓存头不动', () => {
    expect(pageCacheHeaders('600')).toEqual([
      {
        source: CACHEABLE_PAGES,
        missing: [{ type: 'header', key: 'rsc' }],
        headers: [
          { key: 'CDN-Cache-Control', value: 'public, s-maxage=600, stale-while-revalidate=3600' },
        ],
      },
    ]);
  });

  it('搜索、构建产物、分享预览图和带扩展名的文件不在缓存范围里', () => {
    const matches = (path: string) => new RegExp(`^${CACHEABLE_PAGES}$`).test(path);
    for (const path of ['/', '/feed', '/items/42', '/columns/indie/7', '/about', '/searching']) {
      expect(matches(path), path).toBe(true);
    }
    for (const path of [
      '/search',
      '/search/',
      '/_next/static/chunks/app.css',
      '/opengraph-image',
      '/robots.txt',
      '/icon.svg',
    ]) {
      expect(matches(path), path).toBe(false);
    }
  });
});
