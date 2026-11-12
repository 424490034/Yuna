/**
 * 上下文笔记宿主桥接
 *
 * 目的：工具层不直接依赖会话存储 RPC，通过注册回调完成笔记读写与新上下文段开启，
 * 避免 chatRpc 与 ideChatService 之间形成静态循环依赖。
 */
import type { ContextNotesView } from '../session/contextNotesCore';

/** 归档笔记在工具输出中的最大展示段数 */
const MAX_ARCHIVED_SEGMENTS = 4;

/** 归档笔记单段最大展示字符数 */
const MAX_ARCHIVED_CHARS = 2_000;

/** 归档摘要最大字符数 */
const MAX_ARCHIVE_SUMMARY_CHARS = 4_000;

/** 归档摘要单条消息最大字符数 */
const MAX_ARCHIVE_MESSAGE_CHARS = 300;

/** 笔记读取结果 */
export interface ContextNotesReadResponse {
  /** 是否读取成功 */
  ok: boolean;
  /** 笔记视图（成功时存在） */
  view?: ContextNotesView;
  /** 失败原因 */
  error?: string;
}

/** 笔记写入结果 */
export interface ContextNotesWriteResponse {
  /** 是否写入成功 */
  ok: boolean;
  /** 新条目 id */
  entryId?: string;
  /** 条目所属上下文段 id */
  segmentId?: string;
  /** 失败原因 */
  error?: string;
}

/** 新上下文段请求结果 */
export interface NewContextResponse {
  /** 是否受理 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

/** 宿主回调集合 */
export interface ContextNotesHost {
  /** 读取线程笔记 */
  read: (request: { threadId: string }) => Promise<ContextNotesReadResponse>;
  /** 写入线程笔记 */
  write: (request: { threadId: string; text: string }) => Promise<ContextNotesWriteResponse>;
  /** 登记轮末开启新上下文段 */
  requestNewContext: (request: { threadId: string }) => Promise<NewContextResponse>;
}

/** 已注册宿主 */
let contextNotesHost: ContextNotesHost | null = null;

/**
 * 注册笔记宿主（存储层在 RPC 入口接入；传 null 解绑）
 * @param host 宿主回调集合
 */
export function registerContextNotesHost(host: ContextNotesHost | null): void {
  contextNotesHost = host;
}

/** 读取线程笔记 */
export async function readContextNotesViaHost(threadId: string): Promise<ContextNotesReadResponse> {
  if (!contextNotesHost) {
    return { ok: false, error: 'context-notes-unavailable' };
  }
  return contextNotesHost.read({ threadId });
}

/** 写入线程笔记 */
export async function writeContextNotesViaHost(
  threadId: string,
  text: string,
): Promise<ContextNotesWriteResponse> {
  if (!contextNotesHost) {
    return { ok: false, error: 'context-notes-unavailable' };
  }
  return contextNotesHost.write({ threadId, text });
}

/** 登记轮末开启新上下文段 */
export async function requestNewContextViaHost(threadId: string): Promise<NewContextResponse> {
  if (!contextNotesHost) {
    return { ok: false, error: 'context-notes-unavailable' };
  }
  return contextNotesHost.requestNewContext({ threadId });
}

/** 截断文本到指定字符数 */
function clip(value: string, maxChars: number): string {
  const text = value.trim();
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}

/**
 * 构造旧上下文段的归档摘要（分段落笔记）。
 * @param messages 旧段消息序列
 * @returns 归档摘要；无消息时返回空串
 */
export function buildContextSegmentArchive(
  messages: readonly { role: string; content: string }[],
): string {
  if (messages.length === 0) {
    return '';
  }
  const lines = [
    `[上下文段归档] 旧段共 ${messages.length} 条消息；完整原文可通过 history://current/full 检索。`,
  ];
  let used = lines[0].length;
  for (const message of messages) {
    const line = `- ${message.role}: ${clip(message.content, MAX_ARCHIVE_MESSAGE_CHARS)}`;
    if (used + line.length + 1 > MAX_ARCHIVE_SUMMARY_CHARS) {
      lines.push('- （后续消息已省略，原文仍保留在会话记录中）');
      break;
    }
    lines.push(line);
    used += line.length + 1;
  }
  return lines.join('\n');
}

/**
 * 渲染笔记读取结果为工具文本输出。
 * @param response 宿主读取结果
 * @returns 面向模型的文本
 */
export function formatContextNotesRead(response: ContextNotesReadResponse): string {
  if (!response.ok || !response.view) {
    return `error: ${response.error ?? 'context-notes-unavailable'}`;
  }
  const { current, archived } = response.view;
  const sections: string[] = [];
  sections.push(
    current
      ? `当前上下文段笔记：\n${current.text}`
      : '当前上下文段暂无笔记。',
  );
  const visibleArchived = archived.slice(-MAX_ARCHIVED_SEGMENTS);
  if (visibleArchived.length > 0) {
    const archivedText = visibleArchived
      .map((revision) => `- ${clip(revision.text, MAX_ARCHIVED_CHARS)}`)
      .join('\n');
    sections.push(`已归档上下文段笔记（旧段仍可检索）：\n${archivedText}`);
  }
  return sections.join('\n\n');
}
