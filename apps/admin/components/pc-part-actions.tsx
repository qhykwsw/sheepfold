'use client';

import { Button } from '@sheepfold/ui/components/button';
import { Switch } from '@sheepfold/ui/components/switch';
import { PC_PART_PLATFORM_LABELS, type PcPartPlatform } from '@sheepfold/domain';
import { useTransition } from 'react';
import { toast } from 'sonner';
import { resumePcPartPlatformAction, setPcPartModelHiddenAction } from '@/app/actions';

export function PcPartVisibleSwitch({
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
          await setPcPartModelHiddenAction(id, !visible);
          toast.success(visible ? `已恢复显示：${name}` : `已隐藏：${name}`);
        })
      }
    />
  );
}

export function PcPartResumeButton({ platform }: { platform: PcPartPlatform }) {
  const [pending, startTransition] = useTransition();
  const label = PC_PART_PLATFORM_LABELS[platform];
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await resumePcPartPlatformAction(platform);
          toast.success(`${label}已恢复采集`);
        })
      }
    >
      已处理好，恢复{label}采集
    </Button>
  );
}
