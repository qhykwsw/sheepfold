'use client';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sheepfold/ui/components/select';
import { AGENT_TASK_KINDS, AGENT_TASK_LABELS } from '@sheepfold/domain';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTransition } from 'react';

const ALL = '__all__';

export function AgentKindFilter() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [, startTransition] = useTransition();
  return (
    <Select
      value={params.get('kind') ?? ALL}
      onValueChange={(value) => {
        const next = new URLSearchParams(params);
        if (value === ALL) next.delete('kind');
        else next.set('kind', value);
        next.delete('page');
        next.delete('run');
        const query = next.toString();
        startTransition(() =>
          router.push(query ? `${pathname}?${query}` : pathname, { scroll: false }),
        );
      }}
    >
      <SelectTrigger size="sm" className="w-40 bg-card max-md:w-full" aria-label="按任务筛选">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>全部任务</SelectItem>
        {AGENT_TASK_KINDS.map((kind) => (
          <SelectItem key={kind} value={kind}>
            {AGENT_TASK_LABELS[kind]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
