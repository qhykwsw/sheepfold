'use client';

import { Label } from '@sheepfold/ui/components/label';
import { Switch } from '@sheepfold/ui/components/switch';
import { ToggleGroup, ToggleGroupItem } from '@sheepfold/ui/components/toggle-group';
import { KEY_GROUP, KEY_ITEM } from '@sheepfold/ui/lib/keys';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export function FeedFilters({
  domains,
  importantToggle = true,
}: {
  domains: readonly { slug: string; name: string }[];
  importantToggle?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const update = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('before');
    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  };

  return (
    <div className="flex flex-wrap items-center gap-4">
      <ToggleGroup
        type="single"
        size="sm"
        spacing={1}
        className={KEY_GROUP}
        value={params.get('domain') ?? 'all'}
        onValueChange={(value) => value && update('domain', value === 'all' ? null : value)}
      >
        <ToggleGroupItem value="all" className={KEY_ITEM}>
          全部
        </ToggleGroupItem>
        {domains.map((domain) => (
          <ToggleGroupItem key={domain.slug} value={domain.slug} className={KEY_ITEM}>
            {domain.name}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {importantToggle ? (
        <div className="flex items-center gap-2">
          <Switch
            id="important-only"
            checked={params.get('all') !== '1'}
            onCheckedChange={(checked) => update('all', checked ? null : '1')}
          />
          <Label htmlFor="important-only" className="font-bold">
            只看重要
          </Label>
        </div>
      ) : null}
    </div>
  );
}
