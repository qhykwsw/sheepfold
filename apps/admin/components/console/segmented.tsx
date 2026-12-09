'use client';

import { ToggleGroup, ToggleGroupItem } from '@sheepfold/ui/components/toggle-group';
import { KEY_GROUP, KEY_ITEM } from '@sheepfold/ui/lib/keys';
import { cn } from '@sheepfold/ui/lib/utils';
import type { ReactNode } from 'react';

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: readonly { value: T; label: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as T);
      }}
      variant="default"
      spacing={1}
      aria-label={label}
      className={cn(KEY_GROUP, 'flex-nowrap', className)}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className={cn(KEY_ITEM, 'max-md:flex-1')}
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
