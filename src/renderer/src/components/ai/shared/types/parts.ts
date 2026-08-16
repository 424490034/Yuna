// info YuanMessagePart 联合类型 — 基于 ai SDK UIMessagePart 泛型
// info 自定义 part 通过 YuanDataPartTypes 注册为 DataUIPart，判别字符串为 data-* 前缀
// info 兼容守卫同时匹配旧持久化字符串（error/citation/subagent 等）与新字符串（data-error 等）
// info id/timestamp 通过交叉类型保留为可选字段，避免大规模消费者迁移

import type {
  UIMessagePart,
  UITools,
} from 'ai';

// info 工具类型映射（直接复用 ai SDK 的 UITools 类型，当前无额外静态工具类型扩展）
export type YuanTools = UITools;

// info 工具调用载荷
export interface ToolCallPartData {
  // info 工具调用 ID
  toolCallId: string;
  // info 工具名称
  toolName: string;
  // info 调用参数
  args: Record<string, unknown>;
  // info F36: 审批状态（approval-requested / approval-responded）
  approvalState?: 'approval-requested' | 'approval-responded';
  // info F36: 审批 ID
  approvalId?: string;
  // info F36: 审批决策
  approval?: {
    approved: boolean;
    reason?: string;
  };
  // info 创建时间戳
  timestamp?: number;
}

// info 工具结果载荷
export interface ToolResultPartData {
  // info 工具调用 ID
  toolCallId: string;
  // info 工具名称
  toolName: string;
  // info 返回结果
  result: string;
  // info 是否为错误
  isError?: boolean;
  // info 创建时间戳
  timestamp?: number;
}

// info 错误载荷
export interface ErrorPartData {
  // info 错误消息
  message: string;
  // info 错误码
  code?: string;
  // info 是否可重试
  retryable?: boolean;
  // info HTTP 状态码（如 429/401/503）
  statusCode?: number;
  // info 创建时间戳
  timestamp?: number;
}

// info 引用/来源载荷
export interface CitationPartData {
  // info 引用标题
  title: string;
  // info 引用 URL
  url?: string;
  // info 引用内容
  content?: string;
  // info 创建时间戳
  timestamp?: number;
}

// info 子智能体载荷（旧 subagent 格式数据）
export interface SubagentPartData {
  // info 子智能体标识（builtin:xxx / custom:xxx）
  agentId: string;
  // info 子智能体显示名称
  agentName: string;
  // info 子任务描述
  task: string;
  // info 执行状态
  status: 'running' | 'completed' | 'failed';
  // info 子智能体的输出 parts
  parts: Record<string, unknown>[];
  // info 错误信息（status=failed 时）
  error?: string;
  // info 创建时间戳
  timestamp?: number;
}

// info 标准化 AgentTaskEventPart 数据（新格式，数据嵌套在 data 字段中）
export interface AgentTaskEventPartData {
  // info 子智能体标识
  agentId: string;
  // info 子智能体显示名称
  agentName: string;
  // info 子任务描述
  task: string;
  // info 执行状态
  status: 'running' | 'completed' | 'error';
  // info 子智能体的输出 parts
  parts: Record<string, unknown>[];
  // info 错误信息
  error?: string;
  // info 输出内容
  output?: string;
  // info token 用量
  tokenUsage?: { input: number; output: number };
  // info 创建时间戳
  timestamp?: number;
}

// info 翻译载荷
export interface TranslationPartData {
  // info 源文本
  sourceText: string;
  // info 翻译后的文本
  translatedText: string;
  // info 目标语言
  targetLanguage: string;
  // info 源语言（可选，自动检测时可能缺失）
  sourceLanguage?: string;
  // info 创建时间戳
  timestamp?: number;
}

// info 知识引用载荷
export interface KnowledgeRefPartData {
  // info 知识引用列表
  references: KnowledgeRefItem[];
  // info 创建时间戳
  timestamp?: number;
}

// info 知识引用项 — 单个知识库引用来源信息
export interface KnowledgeRefItem {
  // info 来源标识（知识库名称）
  source: string;
  // info 文档标题
  title: string;
  // info 引用的块内容
  chunkContent: string;
  // info 相关度分数（0-1）
  score: number;
  // info 知识库 ID
  baseId: string;
  // info 知识项 ID
  itemId: string;
}

// info 自定义 DataUIPart 类型映射 — 注册全部自定义 part
// info 每个 key 生成 { type: 'data-<key>', id?, data: <value> } 联合成员
// info 注意：必须使用 type alias（非 interface extends UIDataTypes），
// info 否则继承 Record<string, unknown> 索引签名导致 keyof 退化为 string，Extract 全部失败
export type YuanDataPartTypes = {
  'tool-call': ToolCallPartData;
  'tool-result': ToolResultPartData;
  error: ErrorPartData;
  citation: CitationPartData;
  subagent: SubagentPartData;
  'agent-task-event': AgentTaskEventPartData;
  translation: TranslationPartData;
  'knowledge-ref': KnowledgeRefPartData;
};

// info 基础 SDK 联合类型（不含 id/timestamp 扩展）
type BaseYuanMessagePart = UIMessagePart<YuanDataPartTypes, YuanTools>;

// info 统一消息 part 类型 — SDK 联合 + 可选 id/timestamp（读取兼容）
export type YuanMessagePart = BaseYuanMessagePart & {
  id?: string;
  timestamp?: number;
};

// info SDK 内置 part 类型别名（兼容现有消费者引用）
export type TextPart = Extract<BaseYuanMessagePart, { type: 'text' }> & {
  id?: string;
  timestamp?: number;
};
export type ReasoningPart = Extract<BaseYuanMessagePart, { type: 'reasoning' }> & {
  id?: string;
  timestamp?: number;
};
export type FilePart = Extract<BaseYuanMessagePart, { type: 'file' }> & {
  id?: string;
  timestamp?: number;
  // info 原始本地路径（用户消息文件卡片展示用，可选）
  path?: string;
};

// info 自定义 part 类型别名（Extract 选取 DataUIPart 特定变体 + 可选 id/timestamp）
export type ToolCallPart = Extract<BaseYuanMessagePart, { type: 'data-tool-call' }> & {
  id?: string;
  timestamp?: number;
};
export type ToolResultPart = Extract<BaseYuanMessagePart, { type: 'data-tool-result' }> & {
  id?: string;
  timestamp?: number;
};
export type ErrorPart = Extract<BaseYuanMessagePart, { type: 'data-error' }> & {
  id?: string;
  timestamp?: number;
};
export type CitationPart = Extract<BaseYuanMessagePart, { type: 'data-citation' }> & {
  id?: string;
  timestamp?: number;
};
export type SubagentPart = Extract<BaseYuanMessagePart, { type: 'data-subagent' }> & {
  id?: string;
  timestamp?: number;
};
export type DataAgentTaskEventPart = Extract<
  BaseYuanMessagePart,
  { type: 'data-agent-task-event' }
> & {
  id?: string;
  timestamp?: number;
};
export type DataTranslationPart = Extract<BaseYuanMessagePart, { type: 'data-translation' }> & {
  id?: string;
  timestamp?: number;
};
export type KnowledgeRefPart = Extract<BaseYuanMessagePart, { type: 'data-knowledge-ref' }> & {
  id?: string;
  timestamp?: number;
};

// info 兼容守卫：同时匹配旧持久化字符串（error）与新字符串（data-error）
// info 旧持久化消息的 part.type 无 data- 前缀，直接切换会导致渲染失效
export function isErrorPart(part: YuanMessagePart): part is ErrorPart {
  return part.type === 'data-error' || (part as { type?: string }).type === 'error';
}

// info 兼容守卫：引用/来源
export function isCitationPart(part: YuanMessagePart): part is CitationPart {
  return part.type === 'data-citation' || (part as { type?: string }).type === 'citation';
}

// info 兼容守卫：子智能体（含旧 subagent 与 agent-task-event）
export function isSubagentPart(part: YuanMessagePart): part is SubagentPart {
  return part.type === 'data-subagent' || (part as { type?: string }).type === 'subagent';
}

// info 兼容守卫：AgentTaskEvent（新格式 data-agent-task-event / 旧格式 agent-task-event）
export function isAgentTaskPart(part: YuanMessagePart): part is DataAgentTaskEventPart {
  return part.type === 'data-agent-task-event' || (part as { type?: string }).type === 'agent-task-event';
}

// info 兼容守卫：知识引用
export function isKnowledgeRefPart(part: YuanMessagePart): part is KnowledgeRefPart {
  return part.type === 'data-knowledge-ref' || (part as { type?: string }).type === 'knowledge-ref';
}

// info 兼容守卫：工具调用
export function isToolCallPart(part: YuanMessagePart): part is ToolCallPart {
  return part.type === 'data-tool-call' || (part as { type?: string }).type === 'tool-call';
}

// info 兼容守卫：工具结果
export function isToolResultPart(part: YuanMessagePart): part is ToolResultPart {
  return part.type === 'data-tool-result' || (part as { type?: string }).type === 'tool-result';
}

// info 兼容守卫：翻译块（旧版与新版判别字符串均为 data-translation，仅需单一检查）
export function isTranslationPart(part: YuanMessagePart): part is DataTranslationPart {
  return part.type === 'data-translation';
}

// info 统一读取 part 时间戳（新格式 data.timestamp / 旧格式顶层 timestamp）
export function getPartTimestamp(part: YuanMessagePart): number | undefined {
  const legacy = (part as { timestamp?: unknown }).timestamp;
  if (typeof legacy === 'number') return legacy;
  const data = (part as { data?: { timestamp?: unknown } }).data;
  if (data && typeof data.timestamp === 'number') return data.timestamp;
  return undefined;
}

// info 统一读取 part id（DataUIPart 原生 id / 旧格式顶层 id）
export function getPartId(part: YuanMessagePart): string | undefined {
  return (part as { id?: string }).id;
}

// info 将旧格式 subagent part 转换为新格式 data-agent-task-event
export function toAgentTaskEventPart(old: {
  id?: string;
  timestamp?: number;
  agentId: string;
  agentName: string;
  task: string;
  status: 'running' | 'completed' | 'failed';
  parts: Record<string, unknown>[];
  error?: string;
}): DataAgentTaskEventPart {
  return {
    id: old.id,
    type: 'data-agent-task-event',
    timestamp: old.timestamp,
    data: {
      agentId: old.agentId,
      agentName: old.agentName,
      task: old.task,
      status: old.status === 'failed' ? 'error' : old.status,
      parts: old.parts || [],
      error: old.error,
    },
  };
}

// info 将新格式 data-agent-task-event 转换为旧格式 subagent part
export function fromAgentTaskEventPart(newPart: {
  id?: string;
  timestamp?: number;
  data: AgentTaskEventPartData;
}): SubagentPart {
  return {
    id: newPart.id,
    type: 'data-subagent',
    timestamp: newPart.timestamp,
    data: {
      agentId: newPart.data.agentId,
      agentName: newPart.data.agentName,
      task: newPart.data.task,
      status: newPart.data.status === 'error' ? 'failed' : newPart.data.status,
      parts: newPart.data.parts || [],
      error: newPart.data.error,
    },
  };
}
