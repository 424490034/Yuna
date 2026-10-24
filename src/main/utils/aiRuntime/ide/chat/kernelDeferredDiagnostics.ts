// info 内核 LSP 延迟诊断缓冲：worker lsp-event 帧到达后按线程暂存，下一轮 prepareStep 折入注入
// info 复用 advisor 旁注的双去重缓冲模式（同线程待投递指纹去重 + 已投递指纹记忆）

import { produce } from 'immer';

/** 延迟诊断条目（worker DeferredDiagnosticsEntry 形状的线程侧最小面） */
export interface KernelDeferredDiagnosticsEntry {
  /** 诊断归属文件（绝对路径） */
  path: string;
  /** 一行严重度汇总（如 "2 errors"） */
  summary: string;
  /** 已格式化的诊断行 */
  messages: string[];
  /** 任一消息为 error 级 */
  errored: boolean;
}

/** 按线程待投递缓冲 */
const pendingByThread = new Map<string, KernelDeferredDiagnosticsEntry[]>();

/** 已投递指纹（防同线程重复注入同内容诊断） */
const seenByThread = new Map<string, Set<string>>();

/** 指纹（消息正文拼接哈希；空消息不产生指纹） */
function fingerprintEntry(entry: KernelDeferredDiagnosticsEntry): string {
  if (entry.messages.length === 0) return '';
  return `${entry.path}::${entry.messages.join('|')}`;
}

/** 单线程待投递缓冲上限（防异常风暴撑爆内存；超出丢弃最旧） */
const MAX_PENDING_PER_THREAD = 64;

/** 追加延迟诊断（同线程内指纹去重；与已投递记忆比对防重复注入） */
export function pushKernelDeferredDiagnostics(
  threadId: string,
  entries: KernelDeferredDiagnosticsEntry[],
): void {
  if (!threadId || entries.length === 0) {
    return;
  }
  const existing = pendingByThread.get(threadId) ?? [];
  const seenPending = new Set(existing.map(fingerprintEntry));
  const seenBefore = seenByThread.get(threadId);
  // info produce 结构共享 + 产物冻结（防外部意外突变污染缓冲）
  const next = produce(existing, (draft) => {
    for (const entry of entries) {
      const fingerprint = fingerprintEntry(entry);
      if (!fingerprint || seenPending.has(fingerprint) || seenBefore?.has(fingerprint)) {
        continue;
      }
      seenPending.add(fingerprint);
      draft.push(entry);
    }
  });
  // info 上限保护：异常风暴时丢弃最旧条目（保最新诊断可见性）
  const trimmed = next.length > MAX_PENDING_PER_THREAD ? next.slice(-MAX_PENDING_PER_THREAD) : next;
  if (trimmed.length > 0) {
    pendingByThread.set(threadId, trimmed);
  }
}

/** 原子取出（清空待投递），并把取出项指纹并入已投递记忆 */
export function takeKernelDeferredDiagnostics(
  threadId: string,
): KernelDeferredDiagnosticsEntry[] {
  const entries = pendingByThread.get(threadId);
  if (!entries || entries.length === 0) {
    return [];
  }
  pendingByThread.delete(threadId);
  const seen = seenByThread.get(threadId) ?? new Set<string>();
  for (const entry of entries) {
    const fingerprint = fingerprintEntry(entry);
    if (fingerprint) seen.add(fingerprint);
  }
  seenByThread.set(threadId, seen);
  return entries;
}

/** 清理线程缓冲（中止/删除会话时调用） */
export function clearKernelDeferredDiagnostics(threadId: string): void {
  pendingByThread.delete(threadId);
  seenByThread.delete(threadId);
}

/** 格式化为注入消息（系统旁注标记，供模型识别为延迟诊断） */
export function formatKernelDiagnosticsMessage(
  entries: KernelDeferredDiagnosticsEntry[],
): string {
  const lines = entries.flatMap((entry) => [
    `${entry.path} — ${entry.summary}`,
    ...entry.messages.map((message) => `  ${message}`),
  ]);
  return ['<deferred-diagnostics>', ...lines, '</deferred-diagnostics>'].join('\n');
}
