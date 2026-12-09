import { cn } from '@sheepfold/ui/lib/utils';
import { PixelSheep } from '@sheepfold/ui/brand/pixel-sheep';

export function SheepComment({ text, lead = false }: { text: string; lead?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-1.5 grid size-[42px] shrink-0 place-items-center rounded-[12px] border-[2.5px] border-foreground bg-brand">
        <PixelSheep className="w-8" />
      </span>
      <div className="relative min-w-0 flex-1 rounded-[16px] border-[2.5px] border-foreground bg-background px-4 pt-4 pb-3 before:absolute before:top-[18px] before:-left-[9px] before:size-[14px] before:rotate-45 before:border-b-[2.5px] before:border-l-[2.5px] before:border-foreground before:bg-background before:content-['']">
        <span className="absolute -top-[11px] left-4 rounded-[6px] bg-foreground px-2 py-px text-xs font-bold text-background">
          羊圈点评
        </span>
        <p
          className={cn(
            'font-medium',
            lead ? 'text-[1.03rem] leading-[1.8]' : 'text-[0.9375rem] leading-[1.75]',
          )}
        >
          {text}
        </p>
      </div>
    </div>
  );
}
