// info AgentManager 消息投影与合并（历史 + 本次会话内存）
import type { YuanMessagePart } from '../../../../../components/ai/shared/types/parts';
import type {
  YunaPanelChatMessage,
  YunaPanelTokenUsage,
} from '../../../yunaPanel/types';

// info 历史消息的可投影结构（仅读取面板所需字段）
export interface ProjectableHistoryMessage {
  // info 消息唯一标识
  id: string;
  // info 消息角色
  role: string;
  // info 消息正文
  content: string;
  // info 结构化 parts（含思考、工具与附件）
  parts?: ReadonlyArray<YuanMessagePart>;
  // info Token 用量元数据
  metadata?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

// info 提取历史消息中的思考文本（reasoning part）
function collectThinking(
  parts: ReadonlyArray<YuanMessagePart> | undefined,
): string | undefined {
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

// info 把历史消息投影为 yuna 面板消息（过滤非对话角色）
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

// info 归一化消息正文：折叠空白，避免格式差异影响语义配对
function normalizeContent(content: string): string {
  return content.replace(/\s+/g, ' ').trim();
}

// info 语义键：角色 + 归一化正文（持久化与 live 的 id 不可靠时的配对依据）
function semanticKey(message: YunaPanelChatMessage): string {
  return `${message.role}\u0000${normalizeContent(message.content)}`;
}

// info 合并历史与内存消息：按语义键与出现顺序配对，历史优先展示，live 未匹配尾部保留
export function mergePanelMessages(
  history: ReadonlyArray<YunaPanelChatMessage>,
  live: ReadonlyArray<YunaPanelChatMessage>,
): YunaPanelChatMessage[] {
  // info 历史语义键的剩余配对配额（同角色同正文按出现顺序一一配对）
  const remaining = new Map<string, number>();
  for (const message of history) {
    const key = semanticKey(message);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }

  // info live 中未被历史覆盖的消息（如尚未持久化的流式尾部）
  const unmatched: YunaPanelChatMessage[] = [];
  for (const message of live) {
    const key = semanticKey(message);
    const count = remaining.get(key) ?? 0;
    if (count > 0) {
      remaining.set(key, count - 1);
      continue;
    }
    unmatched.push(message);
  }

  // info 历史优先（保留持久化 id），其后追加 live 未匹配尾部
  return [...history, ...unmatched];
}
