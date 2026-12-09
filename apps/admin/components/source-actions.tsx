'use client';

import { Button } from '@sheepfold/ui/components/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sheepfold/ui/components/select';
import { Switch } from '@sheepfold/ui/components/switch';
import { SOURCE_TIERS } from '@sheepfold/domain';
import { RefreshCw, ScanSearch, Undo2, Wrench } from 'lucide-react';
import { useTransition } from 'react';
import { toast } from 'sonner';
import {
  refetchSourceAction,
  repairSourceAction,
  reviewEventsAction,
  rollbackConfigAction,
  setSourceEnabledAction,
  setSourceTierAction,
} from '@/app/actions';

export function EnabledSwitch({ sourceId, enabled }: { sourceId: number; enabled: boolean }) {
  const [pending, startTransition] = useTransition();
  return (
    <Switch
      checked={enabled}
      disabled={pending}
      aria-label={enabled ? '停用信源' : '启用信源'}
      onCheckedChange={(checked) =>
        startTransition(async () => {
          await setSourceEnabledAction(sourceId, checked);
          toast.success(checked ? '已启用，下一分钟内开始抓取' : '已停用');
        })
      }
    />
  );
}

export function RefetchButton({ sourceId, name }: { sourceId: number; name: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      disabled={pending}
      aria-label={`重抓 ${name}`}
      onClick={() =>
        startTransition(async () => {
          const { queued } = await refetchSourceAction(sourceId);
          if (queued) toast.success(`已排队重抓：${name}`);
          else toast.info(`${name} 已在队列中`);
        })
      }
    >
      <RefreshCw className={pending ? 'animate-spin' : undefined} />
    </Button>
  );
}

export function RepairButton({ slug }: { slug: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const { queued } = await repairSourceAction(slug);
          if (queued) toast.success('已交给 agent 修复，结果见 Agent 记录');
          else toast.info('这个信源的修复任务已在队列中');
        })
      }
    >
      <Wrench />让 agent 修复
    </Button>
  );
}

export function RollbackButton({
  sourceId,
  configId,
  version,
}: {
  sourceId: number;
  configId: number;
  version: number;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await rollbackConfigAction(sourceId, configId);
          toast.success(`已回滚到 v${version}，下一分钟内重抓`);
        })
      }
    >
      <Undo2 />
      回滚到此版本
    </Button>
  );
}

export function ReviewEventsButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const { queued } = await reviewEventsAction();
          if (queued) toast.success('已排队巡检最近 48 小时的事件');
          else toast.info('巡检任务已在队列中');
        })
      }
    >
      <ScanSearch />
      立即巡检事件
    </Button>
  );
}

export function TierSelect({ sourceId, tier }: { sourceId: number; tier: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Select
      value={tier}
      disabled={pending}
      onValueChange={(value) =>
        startTransition(async () => {
          await setSourceTierAction(sourceId, value);
          toast.success(`级别已改为 ${value}`);
        })
      }
    >
      <SelectTrigger size="sm" className="w-20" aria-label="信源级别">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {SOURCE_TIERS.map((value) => (
          <SelectItem key={value} value={value}>
            {value} 级
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
