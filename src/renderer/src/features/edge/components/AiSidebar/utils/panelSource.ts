// info panelSource — Edge 侧栏消息投影与合并（历史 + 本次会话内存）
import type { YuanMessagePart } from '../../../../../components/ai/shared/types/parts';
import type {
  YunaPanelChatMessage,
  YunaPanelTokenUsage,
} from '../../../../ai/yunaPanel/types';

// info Edge 历史消息的可投影结构（仅读取面板所需字段）
export interface ProjectableHistoryMessage {
  // info 消息唯一标识
  id: string;
  // info 消息角色
  role: string;
  // info 消息正文
  content: string;
  // info 结构化 parts（含思考与工具）
  parts?: ReadonlyArray<YuanMessagePart>;
  // info Token 用量元数据
  metadata?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

// info 提取历史消息中的思考文本（reasoning part）
function collectThinking(parts: ReadonlyArray<YuanMessagePart> | undefined): string | undefined {
  // info 思考片段集合
  const chunks: string[] = [];
  for (const part of parts ?? []) {
    if (part.type !== 'reasoning') {
      continue;
    }
    // info reasoning part 文本
    const text = (part as { text?: string }).text?.trim();
    if (text) {
      chunks.push(text);
    }
  }
  return chunks.length > 0 ? chunks.join('\n\n') : undefined;
}

// info 提取历史消息中的工具调用/结果 parts
function collectToolParts(
  parts: ReadonlyArray<YuanMessagePart> | undefined,
): YuanMessagePart[] | undefined {
  // info 工具 part 集合
  const toolParts = (parts ?? []).filter(
    (part) =>
      part.type === 'data-tool-call' ||
      part.type === 'data-tool-result' ||
      (part as { type?: string }).type === 'tool-call' ||
      (part as { type?: string }).type === 'tool-result',
  );
  return toolParts.length > 0 ? [...toolParts] : undefined;
}

// info 提取历史用户消息附件（file part → 面板文件 chip）
function collectFiles(
  parts: ReadonlyArray<YuanMessagePart> | undefined,
): YunaPanelChatMessage['files'] | undefined {
  // info 附件集合
  const files: Array<{ name: string; path?: string }> = [];
  for (const part of parts ?? []) {
    if (part.type !== 'file') {
      continue;
    }
    // info file part 的地址与文件名
    const view = part as { filename?: string; url?: string };
    // info 数据地址不作为本地路径
    const path = view.url && !view.url.startsWith('data:') ? view.url : undefined;
    files.push({
      name: view.filename ?? path?.split(/[\\/]/).pop() ?? 'file',
      ...(path ? { path } : {}),
    });
  }
  return files.length > 0 ? files : undefined;
}

// info 提取历史消息 Token 用量
function collectTokenUsage(
  metadata: ProjectableHistoryMessage['metadata'],
): YunaPanelTokenUsage | undefined {
  if (!metadata) {
    return undefined;
  }
  // info 面板用量（仅映射真实存在的字段）
  const usage: YunaPanelTokenUsage = {};
  if (metadata.promptTokens !== undefined) {
    usage.inputTokens = metadata.promptTokens;
  }
  if (metadata.completionTokens !== undefined) {
    usage.outputTokens = metadata.completionTokens;
  }
  if (metadata.totalTokens !== undefined) {
    usage.totalTokens = metadata.totalTokens;
  }
  return Object.keys(usage).length > 0 ? usage : undefined;
}

// info 把历史消息投影为 yuna 面板消息（过滤系统消息）
export function projectHistoryMessages(
  messages: ReadonlyArray<ProjectableHistoryMessage>,
): YunaPanelChatMessage[] {
  // info 投影结果
  const projected: YunaPanelChatMessage[] = [];
  for (const message of messages) {
    if (message.role !== 'user' && message.role !== 'assistant') {
      continue;
    }
    projected.push({
      id: message.id,
      role: message.role,
      content: message.content,
      thinking: collectThinking(message.parts),
      toolParts: collectToolParts(message.parts),
      files: message.role === 'user' ? collectFiles(message.parts) : undefined,
      tokenUsage: collectTokenUsage(message.metadata),
    });
  }
  return projected;
}

// info 同 id 时字段级合并：live 只覆盖 content/toolParts，历史字段保留补缺
function mergeLiveOverHistory(
  history: YunaPanelChatMessage,
  live: YunaPanelChatMessage,
): YunaPanelChatMessage {
  return {
    ...history,
    ...live,
    content: live.content,
    toolParts: live.toolParts && live.toolParts.length > 0 ? live.toolParts : history.toolParts,
    thinking: history.thinking?.trim() ? history.thinking : live.thinking,
    files: history.files && history.files.length > 0 ? history.files : live.files,
    tokenUsage: history.tokenUsage ?? live.tokenUsage,
  };
}

// info 合并持久化历史与本次会话内存消息（按 id 去重，历史字段不被整条覆盖）
export function mergePanelMessages(
  history: ReadonlyArray<YunaPanelChatMessage>,
  live: ReadonlyArray<YunaPanelChatMessage>,
): YunaPanelChatMessage[] {
  // info 去重后的消息表
  const merged = new Map<string, YunaPanelChatMessage>();
  // info 保持首次出现顺序的键列表
  const order: string[] = [];

  // info 写入一条消息（同 id 按来源决定覆盖或字段级合并）
  const put = (message: YunaPanelChatMessage, fallbackKey: string, mergeFields: boolean): void => {
    const key = message.id ?? fallbackKey;
    // info 已存在的历史消息
    const existing = merged.get(key);
    if (!existing) {
      order.push(key);
      merged.set(key, message);
      return;
    }
    merged.set(key, mergeFields ? mergeLiveOverHistory(existing, message) : message);
  };

  history.forEach((message, index) => put(message, `history-${index}`, false));
  live.forEach((message, index) => put(message, `live-${index}`, true));

  // info 按首次出现顺序输出
  const result: YunaPanelChatMessage[] = [];
  for (const key of order) {
    const message = merged.get(key);
    if (message) {
      result.push(message);
    }
  }
  return result;
}
