'use client';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sheepfold/ui/components/select';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export function QuerySelect({
  param,
  options,
  placeholder,
}: {
  param: string;
  options: readonly { value: string; label: string }[];
  placeholder: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const current = params.get(param) ?? '';
  return (
    <Select
      value={options.some((option) => option.value === current) ? current : ''}
      onValueChange={(value) => {
        const next = new URLSearchParams(params);
        next.set(param, value);
        router.push(`${pathname}?${next.toString()}`);
      }}
    >
      <SelectTrigger
        size="sm"
        className="h-8! w-36 rounded-full border-[2.5px] border-foreground bg-card font-bold shadow-hard-sm"
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
