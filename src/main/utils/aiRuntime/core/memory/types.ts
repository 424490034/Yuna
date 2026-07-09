// info 记忆类型定义与常量
// info 对齐 Claude Code 记忆分类 + 本系统 feature namespace 隔离

// info 记忆作用域命名空间（统一记忆库，用 namespace 区分）
// info 'global' 对所有 feature 可见；其余仅对对应 feature 可见
export const MEMORY_NAMESPACES = [
  'global',
  'edge',
  'terminal',
  'desktop',
  'wallpaper',
] as const;
export type MemoryNamespace = (typeof MEMORY_NAMESPACES)[number];

// info 记忆类型（对齐 Claude Code 记忆分类）
// info user: 用户偏好/画像  feedback: 用户对 agent 行为的纠正  project: 项目/环境事实  reference: 参考资料/约定
export type MemoryType = 'user' | 'feedback' | 'project' | 'reference';

// info 记忆条目（应用层视图）
export interface MemoryItem {
  id: string;
  namespace: MemoryNamespace;
  name: string;
  description: string;
  type: MemoryType;
  body: string;
  createdAt: number;
  updatedAt: number;
}

// info save 输入（id/时间戳由服务生成）
export interface SaveMemoryInput {
  namespace: MemoryNamespace;
  name: string;
  description: string;
  type: MemoryType;
  body: string;
}

// info search 命中结果（含相关度分数）
export interface MemorySearchHit extends MemoryItem {
  score: number;
}

// info 召回默认参数
export const RECALL_DEFAULTS = {
  topK: 5,
} as const;
