import type { AgentTaskKind } from '@sheepfold/domain';
import type { Effort } from '@sheepfold/llm';

export interface AgentModel {
  model: string;
  effort: Effort;
}

const THOROUGH: AgentModel = { model: 'gpt-6.3-astra', effort: 'low' };
const EVERYDAY: AgentModel = { model: 'gpt-6.2-sol', effort: 'low' };
const CHEAP: AgentModel = { model: 'gpt-6-luna', effort: 'medium' };

// 改代码会自动合并上线，用最好的；看屏幕点按钮的步数多、每步都简单，用最便宜的
export const AGENT_MODELS: Record<AgentTaskKind, AgentModel> = {
  repair_source: THOROUGH,
  review_events: EVERYDAY,
  maintain_topics: EVERYDAY,
  write_trend: EVERYDAY,
  find_competitions: EVERYDAY,
  maintain_pc_parts: EVERYDAY,
  browse_pc_parts: CHEAP,
};
