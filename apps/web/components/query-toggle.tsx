'use client';

import { Toggle } from '@sheepfold/ui/components/toggle';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { KEY_TOGGLE } from '@sheepfold/ui/lib/keys';

export function QueryToggle({ param, children }: { param: string; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <Toggle
      size="sm"
      className={KEY_TOGGLE}
      pressed={params.get(param) === '1'}
      onPressedChange={(pressed) => {
        const next = new URLSearchParams(params);
        if (pressed) next.set(param, '1');
        else next.delete(param);
        const query = next.toString();
        router.push(query ? `${pathname}?${query}` : pathname);
      }}
    >
      {children}
    </Toggle>
  );
}
