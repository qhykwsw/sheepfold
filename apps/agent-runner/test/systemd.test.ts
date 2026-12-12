import { AGENT_TASK_EXPIRE_SECONDS } from '@sheepfold/queue';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const unit = readFileSync(
  new URL('../../../deploy/systemd/sheepfold-agent-runner.service', import.meta.url),
  'utf8',
);

describe('sheepfold-agent-runner.service', () => {
  // systemd 先到点就会把 codex 一起强杀
  it('TimeoutStopSec 比 agent 任务的队列时限长', () => {
    const minutes = Number(/^TimeoutStopSec=(\d+)min$/m.exec(unit)?.[1]);
    expect(minutes * 60).toBeGreaterThan(AGENT_TASK_EXPIRE_SECONDS);
  });
});
