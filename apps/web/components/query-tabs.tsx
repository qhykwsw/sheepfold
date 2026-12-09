'use client';

import { ToggleGroup, ToggleGroupItem } from '@sheepfold/ui/components/toggle-group';
import { KEY_GROUP, KEY_ITEM } from '@sheepfold/ui/lib/keys';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export function QueryTabs({
  param,
  options,
  defaultValue,
  resets = [],
}: {
  param: string;
  options: readonly { value: string; label: string }[];
  defaultValue: string;
  resets?: readonly string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <ToggleGroup
      type="single"
      size="sm"
      spacing={1}
      className={KEY_GROUP}
      value={params.get(param) ?? defaultValue}
      onValueChange={(value) => {
        if (!value) return;
        const next = new URLSearchParams(params);
        for (const key of resets) next.delete(key);
        if (value === defaultValue) next.delete(param);
        else next.set(param, value);
        const query = next.toString();
        router.push(query ? `${pathname}?${query}` : pathname);
      }}
    >
      {options.map((option) => (
        <ToggleGroupItem key={option.value} value={option.value} className={KEY_ITEM}>
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
