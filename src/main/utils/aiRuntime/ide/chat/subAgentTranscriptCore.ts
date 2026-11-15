/**
 * subAgentTranscriptCore — 子 agent 运行轨迹 transcript 落盘纯核心（洋葱圈 Core 层）
 * threadStore.appendAgentTranscript 语义：
 *  - 路径：<store 目录>/subagent_transcripts/<sanitize(threadId)>/<sanitize(agentId)>.transcript.md
 *  - 内容：正文/thinking 全文、[tool] 名 + 截断 args、[result] 名 + success 标志
 * 纯逻辑无 IO：写盘执行器由 Service 层注入，便于单测。
 */

/** transcript 文件名后缀；与最终结果 sidecar 的 .md 分离，避免完成态覆盖轨迹 */
export const SUBAGENT_TRANSCRIPT_SUFFIX = '.transcript.md';

/** transcript 单段 chunk 类型（与子 agent 流事件一一对应） */
export type SubAgentTranscriptChunk =
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool-call'; name: string; argsJson: string }
  | { kind: 'tool-result'; name: string; success: boolean };

/** 路径清洗（非法字符转 _，限长 120） */
export function sanitizeTranscriptFilePart(input: string): string {
  return input.replace(/[^a-zA-Z0-9_.-]+/g, '_').slice(0, 120);
}

/** transcript 根目录（store 文件同目录下 subagent_transcripts/） */
export function transcriptRootDir(storeDir: string | null): string | null {
  if (!storeDir) {
    return null;
  }
  return `${storeDir.replace(/[\\/]+$/, '')}/subagent_transcripts`;
}

/** transcript 文件绝对路径（storeDir 缺失返回 null） */
export function getAgentTranscriptPath(
  storeDir: string | null,
  threadId: string,
  agentId: string,
): string | null {
  const root = transcriptRootDir(storeDir);
  if (!root) {
    return null;
  }
  return `${root}/${sanitizeTranscriptFilePart(threadId)}/${sanitizeTranscriptFilePart(agentId)}${SUBAGENT_TRANSCRIPT_SUFFIX}`;
}

/** 工具调用 args 序列化截断（200 字符上限） */
export function truncateToolCallArgs(argsJson: string, max = 200): string {
  return argsJson.length > max ? `${argsJson.slice(0, max)}` : argsJson;
}

/** chunk → 追加写文本（空文本返回空串，调用方跳过写盘） */
export function transcriptChunkToText(chunk: SubAgentTranscriptChunk): string {
  switch (chunk.kind) {
    case 'text':
    case 'thinking':
      return chunk.text;
    case 'tool-call':
      return `\n[tool] ${chunk.name} ${truncateToolCallArgs(chunk.argsJson)}\n`;
    case 'tool-result':
      return `\n[result] ${chunk.name} success=${chunk.success}\n`;
  }
}

/** 工具结果展示文本：Error 取 message，其余保持字符串/JSON 的原有展示语义 */
export function resolveToolResultDisplayText(raw: unknown): string {
  if (typeof raw === 'string') {
    return raw;
  }
  if (raw instanceof Error) {
    return raw.message;
  }
  return JSON.stringify(raw) ?? '';
}

/** 工具结果标记转义：防止 result 内嵌 </tool_result> 破坏标记结构 */
export function escapeToolResultForMarker(raw: string): string {
  return raw.split('</tool_result>').join('</tool\u200c_result>');
}

/** legacy 工具调用标记（渲染层解析为活动块） */
export function toolCallMarkerLegacy(
  name: string,
  args: Record<string, unknown>,
): string {
  const safeArgs = JSON.stringify(args);
  return `\n<tool_call tool="${name}">${safeArgs}</tool_call>\n`;
}

/** legacy 工具结果标记（截断 3000 + 转义） */
export function toolResultMarkerLegacy(
  name: string,
  result: string,
  success: boolean,
): string {
  const truncated =
    result.length > 3000 ? `${result.slice(0, 3000)}\n... (truncated)` : result;
  const safe = escapeToolResultForMarker(truncated);
  return `<tool_result tool="${name}" success="${success}">${safe}</tool_result>\n`;
}

/** transcript 写盘执行器形状（Service 层实现；返回 null 表示 storeDir 未就绪跳过） */
export type TranscriptAppender = (threadId: string, agentId: string, chunk: string) => void;

/** 创建注入式 appendAgentTranscript（目录懒创建 + 同步追加；失败告警不抛出） */
export function createTranscriptAppender(
  storeDir: string | null,
  appendFile: (file: string, chunk: string) => void,
): TranscriptAppender {
  return (threadId, agentId, chunk) => {
    if (!chunk) {
      return;
    }
    const file = getAgentTranscriptPath(storeDir, threadId, agentId);
    if (!file) {
      return;
    }
    try {
      appendFile(file, chunk);
    } catch (err) {
      console.warn(
        '[sub-agent transcript] 追加失败:',
        err instanceof Error ? err.message : err,
      );
    }
  };
}
