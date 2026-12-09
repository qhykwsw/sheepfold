import { listFailedItems, requeueFailedItems } from '@sheepfold/db';
import {
  ACTIVE_ITEM_STAGES,
  ITEM_STAGE_LABELS,
  type ItemStage,
  isGatewayFailureMessage,
} from '@sheepfold/domain';
import { CommandError, record, time, type CommandDeps } from './commands';

const REQUEUE_PREVIEW_LIMIT = 20;

function stageCounts(stages: readonly ItemStage[]): string {
  return ACTIVE_ITEM_STAGES.flatMap((stage) => {
    const count = stages.filter((s) => s === stage).length;
    return count > 0 ? [`待${ITEM_STAGE_LABELS[stage]} ${count} 个`] : [];
  }).join('，');
}

// 状态码相同的算一类：后面的请求编号每条都不一样
const reasonKey = (error: string) => /(?:^|：)(\d{3}) /.exec(error)?.[1] ?? error.slice(0, 40);

export async function itemsRequeueFailed(
  deps: CommandDeps,
  options: { apply: boolean; note?: string | undefined },
): Promise<string> {
  const note = options.note?.trim();
  if (options.apply && !note) throw new CommandError('需要用 --note 说明理由');
  const failed = await listFailedItems(deps.db);
  const targets = failed.flatMap((item) =>
    item.failedStage && item.stageError && isGatewayFailureMessage(item.stageError)
      ? [{ ...item, failedStage: item.failedStage, stageError: item.stageError }]
      : [],
  );
  if (targets.length === 0) {
    return `标为失败的条目共 ${failed.length} 个，没有 LLM 网关故障造成的，不用放回。`;
  }
  const others =
    failed.length > targets.length
      ? [`其余 ${failed.length - targets.length} 个失败的条目不是网关故障造成的，不动。`]
      : [];

  if (!options.apply) {
    const reasons = Object.values(Object.groupBy(targets, (item) => reasonKey(item.stageError)))
      .map((group) => ({ count: group!.length, example: group![0]!.stageError }))
      .sort((a, b) => b.count - a.count);
    return [
      `标为失败的条目共 ${failed.length} 个，其中 ${targets.length} 个是 LLM 网关故障造成的，会放回失败的阶段重新处理：`,
      `  ${stageCounts(targets.map((item) => item.failedStage))}；发现时间 ${time(targets.at(-1)!.discoveredAt)} ~ ${time(targets[0]!.discoveredAt)}`,
      '按失败原因：',
      ...reasons.map(
        ({ count, example }) => `  ${count} 个：${example.replace(/\s+/g, ' ').slice(0, 100)}`,
      ),
      targets.length > REQUEUE_PREVIEW_LIMIT
        ? `最近发现的 ${REQUEUE_PREVIEW_LIMIT} 个：`
        : '条目：',
      ...targets
        .slice(0, REQUEUE_PREVIEW_LIMIT)
        .map(
          (item) =>
            `  i${item.id} ${time(item.discoveredAt)} ${ITEM_STAGE_LABELS[item.failedStage]}失败 ${item.sourceName}｜${item.title}`,
        ),
      ...others,
      '还没有改动。确认网关已恢复后加 --apply --note <理由> 执行。',
    ].join('\n');
  }

  const requeued = await requeueFailedItems(
    deps.db,
    targets.map((item) => item.id),
  );
  await record(
    deps,
    'items.requeue-failed',
    `${requeued.length} 个条目`,
    { itemIds: requeued.map((row) => row.id) },
    note!,
  );
  return [
    `已把 ${requeued.length} 个条目放回处理流程：${stageCounts(requeued.map((row) => row.stage))}；worker 下一分钟起重新派发。`,
    ...others,
  ].join('\n');
}
