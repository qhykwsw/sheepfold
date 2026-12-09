import { Star } from 'lucide-react';

export function ImportantBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border-2 border-foreground bg-brand px-2 py-px text-xs font-bold text-foreground">
      <Star className="size-3 fill-current" strokeWidth={0} />
      重要
    </span>
  );
}
