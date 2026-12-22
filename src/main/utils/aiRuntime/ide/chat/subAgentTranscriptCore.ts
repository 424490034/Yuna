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

/** 转录写盘批处理默认间隔（毫秒）；与会话事件批写窗口同量级，可由调用方覆盖 */
export const TRANSCRIPT_FLUSH_INTERVAL_MS = 200;

/** 单文件缓冲达到该字符数时立即触发冲刷，避免内存无界累积 */
export const TRANSCRIPT_FLUSH_THRESHOLD_CHARS = 64 * 1024;

/** 转录写盘批处理选项 */
export interface CreateTranscriptAppenderOptions {
  /** 定时冲刷间隔（毫秒）；缺省 TRANSCRIPT_FLUSH_INTERVAL_MS */
  flushIntervalMs?: number;
  /** 缓冲字符阈值；缺省 TRANSCRIPT_FLUSH_THRESHOLD_CHARS */
  flushThresholdChars?: number;
  /** 定时器注入（测试用）；返回取消句柄 */
  setTimer?: (run: () => void, ms: number) => { cancel: () => void };
}

/** 转录追加器句柄：可直接当函数调用（append），并附带 flush 能力 */
export interface TranscriptAppenderHandle {
  /** 追加一段转录文本（进入对应文件缓冲，按定时/阈值批量写） */
  (threadId: string, agentId: string, chunk: string): void;
  /** 立即冲刷指定文件（或全部文件）的待写缓冲；返回写盘 Promise */
  flush: (threadId?: string, agentId?: string) => Promise<void>;
}

/** 默认定时器（真实时钟） */
function scheduleTranscriptTimer(run: () => void, ms: number): { cancel: () => void } {
  const timer = setTimeout(run, ms);
  timer.unref?.();
  return { cancel: () => clearTimeout(timer) };
}

/**
 * 创建批处理的转录追加器（参考 DSH 会话事件的有界批写模型）：
 * - 逐 delta 只做内存字符串累积，不触碰文件系统（同步 IO 不再占用主线程事件循环）；
 * - 定时窗口（默认 200ms）或单文件缓冲达到阈值时合并后一次性异步 append；
 * - flush 用于回合结束/结算时保证已缓冲内容落盘；写失败保留缓冲并告警，不抛出。
 * 兼容原有 TranscriptAppender 调用形态：返回对象可直接按函数调用。
 */
export function createTranscriptAppender(
  storeDir: string | null,
  appendFile: (file: string, chunk: string) => void | Promise<void>,
  options: CreateTranscriptAppenderOptions = {},
): TranscriptAppenderHandle {
  const flushIntervalMs = Math.max(0, options.flushIntervalMs ?? TRANSCRIPT_FLUSH_INTERVAL_MS);
  const flushThresholdChars = Math.max(1, options.flushThresholdChars ?? TRANSCRIPT_FLUSH_THRESHOLD_CHARS);
  const setTimer = options.setTimer ?? scheduleTranscriptTimer;
  /** 每个文件待写缓冲 */
  const pending = new Map<string, string>();
  /** 正在进行的写盘链（串行，避免并发 append 乱序） */
  let writeChain: Promise<void> = Promise.resolve();
  /** 定时器句柄（首次追加时创建，冲刷后取消） */
  let timer: { cancel: () => void } | null = null;
  /** 取消待执行的定时器 */
  const cancelTimer = (): void => {
    if (timer !== null) {
      timer.cancel();
      timer = null;
    }
  };
  /** 把指定文件（或全部文件）的待写缓冲取出并串行写盘；失败保留缓冲等下次重试 */
  const drain = (target?: { threadId: string; agentId: string }): Promise<void> => {
    const entries: Array<{ file: string; chunk: string }> = [];
    if (target) {
      const file = getAgentTranscriptPath(storeDir, target.threadId, target.agentId);
      if (file) {
        const chunk = pending.get(file);
        if (chunk) {
          pending.delete(file);
          entries.push({ file, chunk });
        }
      }
    } else {
      for (const [file, chunk] of pending) {
        if (chunk) {
          entries.push({ file, chunk });
        }
      }
      pending.clear();
    }
    if (entries.length === 0) {
      return writeChain;
    }
    writeChain = writeChain.then(async () => {
      for (const { file, chunk } of entries) {
        try {
          await appendFile(file, chunk);
        } catch (err) {
          // 失败保留缓冲，拼回待写队列头部等待下次冲刷补写；诊断告警不抛出
          pending.set(file, chunk + (pending.get(file) ?? ''));
          console.warn(
            '[sub-agent transcript] 追加失败:',
            err instanceof Error ? err.message : String(err),
          );
        }
      }
    });
    return writeChain;
  };
  /** 安排下一次定时冲刷（已有定时器时不重复创建） */
  const armTimer = (): void => {
    if (timer !== null) {
      return;
    }
    timer = setTimer(() => {
      timer = null;
      void drain();
    }, flushIntervalMs);
  };
  /** 追加器可调用对象 */
  const appender = Object.assign(
    (threadId: string, agentId: string, chunk: string): void => {
      if (!chunk) {
        return;
      }
      const file = getAgentTranscriptPath(storeDir, threadId, agentId);
      if (!file) {
        return;
      }
      const merged = (pending.get(file) ?? '') + chunk;
      pending.set(file, merged);
      if (merged.length >= flushThresholdChars) {
        cancelTimer();
        void drain({ threadId, agentId });
      } else {
        armTimer();
      }
    },
    {
      flush: (threadId?: string, agentId?: string): Promise<void> => {
        cancelTimer();
        if (threadId !== undefined && agentId !== undefined) {
          return drain({ threadId, agentId });
        }
        return drain();
      },
    },
  );
  return appender;
}
