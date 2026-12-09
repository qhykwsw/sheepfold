'use client';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@sheepfold/ui/components/sheet';
import { Skeleton } from '@sheepfold/ui/components/skeleton';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';

export function DetailSheet({
  param,
  selected,
  title,
  description,
  children,
}: {
  param: string;
  selected: string | null;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [, startTransition] = useTransition();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [shown, setShown] = useState({ key: selected, title, description, children });
  if (selected !== shown.key && selected !== null) {
    setShown({ key: selected, title, description, children });
    setDismissed(null);
  } else if (selected !== null && (shown.children !== children || shown.title !== title)) {
    setShown({ key: selected, title, description, children });
  }
  if (selected === null && dismissed !== null) setDismissed(null);

  const open = selected !== null && dismissed !== selected;

  const close = () => {
    setDismissed(selected);
    const next = new URLSearchParams(params);
    next.delete(param);
    const query = next.toString();
    startTransition(() =>
      router.push(query ? `${pathname}?${query}` : pathname, { scroll: false }),
    );
  };

  return (
    <Sheet open={open} onOpenChange={(value) => (value ? null : close())}>
      <SheetContent
        side="right"
        className="w-full gap-0 overflow-y-auto border-l-[2.5px] border-foreground bg-background p-0 data-[side=right]:sm:max-w-[680px]"
      >
        <SheetHeader className="sticky top-0 z-10 border-b-[2.5px] border-foreground bg-brand px-5 py-4 pr-12 max-md:px-4">
          <SheetTitle className="text-lg font-black">{shown.title}</SheetTitle>
          {shown.description ? (
            <SheetDescription asChild>
              <div className="text-xs">{shown.description}</div>
            </SheetDescription>
          ) : (
            <SheetDescription className="sr-only">详情</SheetDescription>
          )}
        </SheetHeader>
        <div className="flex flex-col gap-5 px-5 py-5 max-md:px-4">{shown.children}</div>
      </SheetContent>
    </Sheet>
  );
}

export function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-label="正在加载">
      <Skeleton className="h-5 w-1/3" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-5 w-1/4" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
