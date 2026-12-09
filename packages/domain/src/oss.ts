export const OSS_CATEGORIES = [
  'llm',
  'agents',
  'apps',
  'multimodal',
  'training',
  'engines',
  'gamedev',
  'games',
] as const;
export type OssCategory = (typeof OSS_CATEGORIES)[number];

export const OSS_CATEGORY_LABELS: Record<OssCategory, string> = {
  llm: '大模型与推理部署',
  agents: '智能体与编程工具',
  apps: '应用与知识库',
  multimodal: '多模态与生成',
  training: '训练评测与数据',
  engines: '引擎与框架',
  gamedev: '开发工具与资源',
  games: '开源游戏与模组',
};

export const OSS_CATEGORY_DOMAINS: Record<OssCategory, string> = {
  llm: 'ai',
  agents: 'ai',
  apps: 'ai',
  multimodal: 'ai',
  training: 'ai',
  engines: 'game',
  gamedev: 'game',
  games: 'game',
};

export const OSS_CATEGORY_HINTS: Record<OssCategory, string> = {
  llm: '模型权重与架构、推理引擎、量化与部署、本地运行大模型的工具',
  agents: '智能体框架、MCP 服务、编程助手、浏览器或电脑操作智能体',
  apps: '基于大模型的应用：RAG 与知识库、聊天前端、工作流编排、翻译与写作工具',
  multimodal: '图像、视频、语音、音乐、3D 的生成与理解',
  training: '训练与微调框架、强化学习、评测基准、数据集与数据处理工具',
  engines: '游戏引擎、渲染与物理引擎、游戏框架',
  gamedev: '游戏开发工具：编辑器插件、美术与音频工具、关卡与剧情工具、AI 辅助游戏开发',
  games: '开源的游戏本身、模组、模拟器、游戏引擎的复刻',
};

export const OSS_NEW_DAYS = 90;
export const OSS_ACTIVE_DAYS = 365;
export const OSS_GROWTH_DAYS = 7;

export interface GithubRepo {
  // GraphQL 的 node id，仓库改名、转移后不变
  githubId: string;
  fullName: string;
  description: string | null;
  homepage: string | null;
  language: string | null;
  topics: string[];
  stars: number;
  createdAt: Date;
  pushedAt: Date | null;
  archived: boolean;
  fork: boolean;
}

export function ossCategoriesOf(domain: string): OssCategory[] {
  return OSS_CATEGORIES.filter((category) => OSS_CATEGORY_DOMAINS[category] === domain);
}
