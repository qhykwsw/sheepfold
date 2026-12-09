'use client';

import { useEffect, useSyncExternalStore } from 'react';

const KEY = 'sheepfold:feed:last-read';

let previous: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// 开发模式会把 effect 连着执行两遍，第二遍读到的已经是新位置，不能拿它当"上次"
let justRecorded = false;

export function LastReadTracker({ newest }: { newest: string }) {
  useEffect(() => {
    try {
      const stored = localStorage.getItem(KEY);
      if (stored !== newest) {
        previous = stored;
        localStorage.setItem(KEY, newest);
        justRecorded = true;
        setTimeout(() => {
          justRecorded = false;
        }, 0);
      } else if (!justRecorded) {
        previous = null;
      }
    } catch {
      previous = null;
    }
    for (const listener of listeners) listener();
  }, [newest]);
  return null;
}

export function LastReadDivider({ newer, older }: { newer: string; older: string }) {
  const last = useSyncExternalStore(
    subscribe,
    () => previous,
    () => null,
  );
  if (!last || !(newer > last && older <= last)) return null;
  return (
    <div role="separator" className="flex items-center gap-3 py-1 text-xs font-bold">
      <span className="dither-50 h-[2px] flex-1" />
      <span className="rounded-full bg-brand px-2.5 py-0.5">上次读到这里</span>
      <span className="dither-50 h-[2px] flex-1" />
    </div>
  );
}
