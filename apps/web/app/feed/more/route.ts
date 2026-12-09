import { activeDomains } from '@/lib/domains';
import { loadFeedPage } from '@/lib/feed';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const domains = await activeDomains();
  const page = await loadFeedPage({
    domain: domains.find((domain) => domain.slug === params.get('domain'))?.slug,
    all: params.get('all') === '1',
    before: params.get('before') ?? undefined,
  });
  return Response.json(page);
}
