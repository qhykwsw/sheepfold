import { readFile, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

// 只认目录里面的 JPEG
export async function screenshotsIn(text: string, dir: string): Promise<string[]> {
  const root = await realpath(dir);
  const named = new Set(
    [...text.matchAll(/[\w./-]+\.jpg\b/g)].map(([path]) => resolve(root, path)),
  );
  const images = await Promise.all(
    [...named].map(async (name) => {
      const path = await realpath(name).catch(() => null);
      return path?.startsWith(root + sep) ? readFile(path, 'base64') : null;
    }),
  );
  return images.filter((image) => image !== null);
}
