/**
 * googleContinuationCore — Gemini 分段长解码纯核心
 *
 * 口径：
 * - 单个输出段以 65,536 token 为界，界尾以 finishReason=CONTINUATION 携带续段令牌；
 * - 携带令牌的 CONTINUATION 帧不再作为终态下发，改为同请求体追加令牌续段；
 * - 无令牌的 CONTINUATION 视为输出被截断，按长度终态（MAX_TOKENS）下发；
 * - 各段用量只上报本段请求，下游按最后一帧用量取值，不累加重复计费。
 */

/** SSE 帧（data 行合并；event 可选） */
export interface SseFrame {
  /** 事件名 */
  event?: string;
  /** 事件负载（多行 data 以换行连接） */
  data: string;
}

/** Gemini 候选帧（仅声明续段与用量所需字段） */
interface GoogleCandidate {
  /** 结束原因 */
  finishReason?: string;
  /** 续段令牌 */
  continuationToken?: string;
  [key: string]: unknown;
}

/** Gemini 响应帧（仅声明续段与用量所需字段） */
interface GoogleContinuationChunk {
  /** 候选列表 */
  candidates?: GoogleCandidate[];
  /** 用量元数据 */
  usageMetadata?: Record<string, unknown>;
  [key: string]: unknown;
}

/** 续段帧判定结果 */
export interface GoogleContinuationDecision {
  /** 有效续段令牌（存在即表示需要续段，且本帧不得作为终态） */
  token?: string;
  /** 重写后的 SSE 负载 */
  data: string;
}

/** 续段终态标识 */
const CONTINUATION_FINISH_REASON = 'CONTINUATION';

/** 无令牌续段映射的截断终态 */
const TRUNCATED_FINISH_REASON = 'MAX_TOKENS';

/** 判定普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 解析 JSON 对象负载（失败返回 undefined） */
function parseChunk(data: string): GoogleContinuationChunk | undefined {
  try {
    const parsed: unknown = JSON.parse(data);
    return isRecord(parsed) ? (parsed as GoogleContinuationChunk) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 判定并重写续段帧。
 *
 * 携带令牌时清除 finishReason/continuationToken 并返回令牌；
 * 未携带令牌时把 CONTINUATION 重写为 MAX_TOKENS，按长度终态结束。
 *
 * @param data SSE 负载文本
 * @returns 续段判定与重写后的负载
 */
export function inspectGoogleContinuationFrame(data: string): GoogleContinuationDecision {
  const chunk = parseChunk(data);
  const candidate = chunk?.candidates?.[0];
  if (!chunk || !candidate || candidate.finishReason !== CONTINUATION_FINISH_REASON) {
    return { data };
  }
  const token =
    typeof candidate.continuationToken === 'string' && candidate.continuationToken.length > 0
      ? candidate.continuationToken
      : undefined;
  const rewrittenCandidate: GoogleCandidate = {
    ...candidate,
    finishReason: token ? undefined : TRUNCATED_FINISH_REASON,
    continuationToken: undefined,
  };
  const rewrittenChunk: GoogleContinuationChunk = {
    ...chunk,
    candidates: [rewrittenCandidate, ...(chunk.candidates?.slice(1) ?? [])],
  };
  return { data: JSON.stringify(rewrittenChunk), ...(token ? { token } : {}) };
}

/**
 * 为续段请求写入令牌：标准 Gemini 请求写顶层 continuationToken，
 * Cloud Code Assist 信封写入 request.continuationToken。
 *
 * @param body 原始请求体
 * @param token 续段令牌
 * @returns 续段请求体
 */
export function withGoogleContinuationToken(
  body: Record<string, unknown>,
  token: string,
): Record<string, unknown> {
  if (isRecord(body.request)) {
    return { ...body, request: { ...body.request, continuationToken: token } };
  }
  return { ...body, continuationToken: token };
}

/** 序列化 SSE 帧 */
export function formatSseFrame(frame: SseFrame): string {
  const eventLine = frame.event ? `event: ${frame.event}\n` : '';
  return `${eventLine}data: ${frame.data}\n\n`;
}

/**
 * 增量 SSE 分帧器：处理跨块边界、CRLF 与多行 data。
 */
export class SseFramer {
  /** 未处理的残留文本 */
  private buffer = '';

  /** 当前事件名 */
  private eventName: string | undefined;

  /** 当前事件的 data 行 */
  private dataLines: string[] = [];

  /**
   * 追加文本并取出已完整的事件帧。
   *
   * @param chunk 新增文本
   * @returns 已完整的事件帧
   */
  push(chunk: string): SseFrame[] {
    this.buffer += chunk;
    const frames: SseFrame[] = [];
    let lineEnd = this.buffer.indexOf('\n');
    while (lineEnd >= 0) {
      const rawLine = this.buffer.slice(0, lineEnd);
      this.buffer = this.buffer.slice(lineEnd + 1);
      this.consumeLine(rawLine, frames);
      lineEnd = this.buffer.indexOf('\n');
    }
    return frames;
  }

  /**
   * 冲刷残留文本（流结束时调用）。
   *
   * @returns 剩余事件帧
   */
  flush(): SseFrame[] {
    const frames: SseFrame[] = [];
    if (this.buffer.length > 0) {
      const rawLine = this.buffer;
      this.buffer = '';
      this.consumeLine(rawLine, frames);
    }
    this.consumeLine('', frames);
    return frames;
  }

  /** 处理单行并按空行切分事件 */
  private consumeLine(rawLine: string, frames: SseFrame[]): void {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line.length === 0) {
      if (this.dataLines.length > 0 || this.eventName !== undefined) {
        frames.push({
          ...(this.eventName ? { event: this.eventName } : {}),
          data: this.dataLines.join('\n'),
        });
      }
      this.eventName = undefined;
      this.dataLines = [];
      return;
    }
    if (line.startsWith(':')) {
      return;
    }
    if (line.startsWith('event:')) {
      this.eventName = line.slice('event:'.length).trim();
      return;
    }
    if (line.startsWith('data:')) {
      this.dataLines.push(line.slice('data:'.length).replace(/^ /, ''));
    }
  }
}
