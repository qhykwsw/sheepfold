import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from '@sheepfold/ui/components/pagination';
import { cn } from '@sheepfold/ui/lib/utils';

export function Pager({
  page,
  pageCount,
  total,
  unit,
  href,
}: {
  page: number;
  pageCount: number;
  total: number;
  unit: string;
  href: (page: number) => string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-t-2 border-foreground px-4 py-2.5 text-xs text-muted-foreground max-md:px-3">
      <span className="tabular-nums">
        共 {total.toLocaleString('zh-CN')} {unit}
      </span>
      {pageCount > 1 ? (
        <Pagination className="mx-0 w-auto justify-end">
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                text="上一页"
                href={href(Math.max(1, page - 1))}
                aria-disabled={page <= 1}
                className={cn(page <= 1 && 'pointer-events-none opacity-40')}
              />
            </PaginationItem>
            <PaginationItem className="px-2 tabular-nums">
              {page} / {pageCount}
            </PaginationItem>
            <PaginationItem>
              <PaginationNext
                text="下一页"
                href={href(Math.min(pageCount, page + 1))}
                aria-disabled={page >= pageCount}
                className={cn(page >= pageCount && 'pointer-events-none opacity-40')}
              />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      ) : null}
    </div>
  );
}
