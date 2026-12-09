'use client';

import { Switch } from '@sheepfold/ui/components/switch';
import { useTransition } from 'react';
import { toast } from 'sonner';
import { setCompetitionHiddenAction } from '@/app/actions';

export function CompetitionVisibleSwitch({
  id,
  name,
  hidden,
}: {
  id: number;
  name: string;
  hidden: boolean;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <Switch
      checked={!hidden}
      disabled={pending}
      aria-label={hidden ? `恢复显示 ${name}` : `隐藏 ${name}`}
      onCheckedChange={(visible) =>
        startTransition(async () => {
          await setCompetitionHiddenAction(id, !visible);
          toast.success(visible ? `已恢复显示：${name}` : `已隐藏：${name}`);
        })
      }
    />
  );
}
