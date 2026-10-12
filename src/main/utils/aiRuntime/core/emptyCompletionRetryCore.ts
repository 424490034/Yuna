/**
 * emptyCompletionRetryCore — 可回放安全的空完成重试判据。
 *
 * provider 一次尝试只有在「尚未产出有意义的助手输出」前才允许丢弃重发：
 * 预输出事件（如 start / 工具调用起始标记）被缓冲，首个文本 / 思考 / 图片 /
 * 工具调用增量事件提交本次尝试并恢复实时流。toolcall_start / toolcall_end
 * 单独出现不提交——流在参数内容到达前中断时，缓冲标记被丢弃并重试。
 *
 * 空完成重试为 opt-in：正常空 stop 也可能是合法结果。瞬态错误重试由调用方策略
 * 单独限次。
 */

/** 空完成重试次数上限（opt-in） */
export const MAX_EMPTY_COMPLETION_RETRIES = 2;
/** 空完成重试基础退避（ms），按 2^n 递增 */
export const EMPTY_COMPLETION_BASE_DELAY_MS = 500;

const NON_WHITESPACE_RE = /\S/;

/** 流事件最小形状（仅声明判定所需字段；未知事件类型按非提交处理） */
export interface CompletionEventLike {
  // info 事件类型（text_delta / thinking_delta / toolcall_delta / *_end / image_end / toolcall_start / toolcall_end ...）
  type: string;
  // info 增量文本（*_delta 事件）
  delta?: string;
  // info 终止内容（*_end 事件）
  content?: string;
}

/** 助手消息内容块最小形状 */
export type AssistantContentBlockLike =
  | { type: 'text'; text: string }
  | { type: 'image' }
  | { type: 'toolCall' }
  | { type: string };

/** 助手消息最小形状 */
export interface AssistantMessageLike {
  content: readonly AssistantContentBlockLike[];
  stopReason?: string;
  stopDetails?: { type?: string };
  errorMessage?: string;
  usage?: { output?: number };
}

// info 判断已完成助手消息是否携带值得投递的内容：图片 / 工具调用 / 非空白文本
export function hasVisibleAssistantContent(message: AssistantMessageLike): boolean {
  for (const block of message.content) {
    if (block.type === 'image') return true;
    if (block.type === 'toolCall') return true;
    if (block.type === 'text') {
      // info 兜底分支持有 string 类型，无法靠联合收窄取到 text，故显式判型
      const text = (block as { text?: unknown }).text;
      if (typeof text === 'string' && NON_WHITESPACE_RE.test(text)) return true;
    }
  }
  return false;
}

/**
 * 判断流事件是否「提交」本次尝试。
 * toolcall_start / toolcall_end 携带零参数数据，不提交；仅非空增量提交工具调用。
 */
export function isMeaningfulCompletionEvent(event: CompletionEventLike): boolean {
  switch (event.type) {
    case 'text_delta':
    case 'thinking_delta':
    case 'toolcall_delta':
      return (event.delta ?? '').length > 0;
    case 'text_end':
    case 'thinking_end':
      return (event.content ?? '').length > 0;
    case 'image_end':
      return true;
    case 'toolcall_start':
    case 'toolcall_end':
      return false;
    default:
      return false;
  }
}

/** 空完成重试判据输入 */
export interface EmptyCompletionRetryInput {
  // info 本次尝试是否已提交（产出过有意义事件）
  committed: boolean;
  // info 已完成助手消息（终态为 done 时提供）
  completedMessage?: AssistantMessageLike;
  // info 已发生的空完成重试次数
  attempts: number;
  // info 是否显式接受空响应（为 true 时不重试）
  acceptEmptyResponse?: boolean;
}

// info 判定终止消息是否构成可重试的空完成：stop + 无可见内容 + output<=1 + 非 pause_turn/compaction
export function shouldRetryEmptyCompletion(input: EmptyCompletionRetryInput): boolean {
  if (input.acceptEmptyResponse === true) return false;
  if (input.committed) return false;
  if (input.attempts >= MAX_EMPTY_COMPLETION_RETRIES) return false;
  const message = input.completedMessage;
  if (!message) return false;
  if (message.stopReason !== 'stop') return false;
  if (message.stopDetails?.type === 'pause_turn') return false;
  if (message.stopDetails?.type === 'compaction') return false;
  if (message.errorMessage) return false;
  if ((message.usage?.output ?? 0) > 1) return false;
  return !hasVisibleAssistantContent(message);
}

// info 第 attempt 次空完成重试的退避时延（attempt 从 0 起）
export function emptyCompletionBackoffMs(attempt: number): number {
  return EMPTY_COMPLETION_BASE_DELAY_MS * 2 ** attempt;
}

/** 预输出事件缓冲器：提交前累计、提交时一次性 flush、丢弃时清空 */
export class PreOutputEventBuffer<T> {
  // info 未提交的预输出事件
  private buffered: T[] = [];

  // info 未提交时入缓冲；已提交后返回 false（调用方直接推送）
  pushIfUncommitted(event: T): boolean {
    this.buffered.push(event);
    return true;
  }

  // info 取出并清空缓冲（提交时 flush）
  drain(): T[] {
    const items = this.buffered;
    this.buffered = [];
    return items;
  }

  // info 丢弃缓冲（重试时清空预输出标记）
  discard(): void {
    this.buffered = [];
  }

  // info 当前缓冲条目数
  get size(): number {
    return this.buffered.length;
  }
}
