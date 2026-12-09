import { Skeleton } from '@sheepfold/ui/components/skeleton';

export default function Loading() {
  return (
    <div className="flex flex-col gap-8" aria-busy="true" aria-label="正在加载">
      <div>
        <Skeleton className="h-12 w-44 rounded-[16px]" />
        <Skeleton className="mt-4 h-4 w-full max-w-xl" />
      </div>
      <div className="frame flex max-w-3xl flex-col gap-7 p-6">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="flex flex-col gap-2.5">
            <Skeleton className="h-6 w-3/5" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        ))}
      </div>
    </div>
  );
}
