import { Badge } from '@sheepfold/ui/components/badge';

export function ItemTags({ tags }: { tags: readonly string[] }) {
  return tags.map((tag) => (
    <Badge key={tag} variant="secondary" className="tabular-nums">
      {tag}
    </Badge>
  ));
}
