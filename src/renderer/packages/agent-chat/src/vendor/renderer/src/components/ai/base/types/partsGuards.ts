// info YuanMessagePart 兼容守卫与读取工具 — 与类型定义分离，保持既有导入语义
import type {
  YuanMessagePart,
  ErrorPart,
  CitationPart,
  SubagentPart,
  DataAgentTaskEventPart,
  KnowledgeRefPart,
  ToolCallPart,
  ToolResultPart,
  DataTranslationPart,
  AgentTaskEventPartData,
} from './partsTypes';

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
