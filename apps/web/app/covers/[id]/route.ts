// 国内打不开 RAWG 的图床，worker 把缩好的封面存进库里，从这里提供
import { getGameCoverFile } from '@sheepfold/db';
import { getDb } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response('Not Found', { status: 404 });
  const file = await getGameCoverFile(getDb(), id);
  if (!file) return new Response('Not Found', { status: 404 });
  return new Response(new Uint8Array(file.data), {
    headers: {
      'content-type': file.contentType,
      'cache-control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
    },
  });
}
