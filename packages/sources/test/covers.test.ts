import { describe, expect, it } from 'vitest';
import { parseRawgSearch, rawgResizedUrl } from '../src/columns/rawg';

describe('RAWG', () => {
  it('解析搜索结果', () => {
    expect(
      parseRawgSearch(
        JSON.stringify({
          results: [
            {
              id: 452634,
              name: 'Grand Theft Auto VI',
              slug: 'grand-theft-auto-vi',
              released: null,
              background_image: 'https://media.rawg.io/media/games/abc/gta6.jpg',
              platforms: [{ platform: { name: 'PlayStation 5' } }],
            },
          ],
        }),
      ),
    ).toEqual([
      {
        id: 452634,
        name: 'Grand Theft Auto VI',
        released: null,
        platforms: ['PlayStation 5'],
        imageUrl: 'https://media.rawg.io/media/games/abc/gta6.jpg',
        url: 'https://rawg.io/games/grand-theft-auto-vi',
      },
    ]);
  });

  it('图床地址换成缩到 640 宽的版本，已经缩过的不再改', () => {
    expect(rawgResizedUrl('https://media.rawg.io/media/games/abc/gta6.jpg')).toBe(
      'https://media.rawg.io/media/resize/640/-/games/abc/gta6.jpg',
    );
    expect(rawgResizedUrl('https://media.rawg.io/media/screenshots/s.jpg')).toBe(
      'https://media.rawg.io/media/resize/640/-/screenshots/s.jpg',
    );
    expect(rawgResizedUrl('https://media.rawg.io/media/resize/640/-/games/abc/gta6.jpg')).toBe(
      'https://media.rawg.io/media/resize/640/-/games/abc/gta6.jpg',
    );
  });
});
