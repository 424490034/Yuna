/**
 * midTurnCompactionCore — 轮内压缩选段纯核心（洋葱圈 Core 层）
 *
 * 职责：在轮内（工具循环中）上下文越过摘要档时，挑选「可安全转写为摘要」的
 * 历史片段：只取纯文本用户/助手消息，遇到工具消息或含工具调用的助手消息即截断
 * （避免摘要后工具调用与结果失去配对）。
 */

/** 压缩时保留的最近消息条数（不参与摘要） */
export const MID_TURN_COMPACT_KEEP_RECENT = 8;

/** 触发摘要的最小字符数（低于该值收益不足，不做压缩） */
export const MID_TURN_COMPACT_MIN_CHARS = 2_000;

/** 消息视图（供选段判定） */
export interface MidTurnMessageView {
  /** 消息角色 */
  role: 'user' | 'assistant' | 'tool' | 'system';
  /** 文本长度（字符） */
  textLength: number;
  /** 助手消息是否含工具调用（含则不可摘要） */
  hasToolCall?: boolean;
}

/** 选段结果 */
export interface MidTurnCompactionSelection {
  /** 起始下标（含） */
  startIndex: number;
  /** 结束下标（含） */
  endIndex: number;
  /** 片段字符总量 */
  charCount: number;
}

/** 该消息是否可安全转写为摘要条目 */
function isSummarizable(message: MidTurnMessageView): boolean {
  if (message.role === 'tool' || message.role === 'system') {
    return false;
  }
  if (message.role === 'assistant' && message.hasToolCall) {
    return false;
  }
  return true;
}

/**
 * 选取最旧的可摘要连续片段：
 * 从最旧开始扫描，遇到不可摘要消息即停；最近 keepRecent 条不参与；
 * 片段字符量不足最小阈值时返回 null（不压缩）。
 */
export function selectMidTurnCompactionRange(
  messages: readonly MidTurnMessageView[],
  opts?: { keepRecent?: number; minChars?: number },
): MidTurnCompactionSelection | null {
  const keepRecent = opts?.keepRecent ?? MID_TURN_COMPACT_KEEP_RECENT;
  const minChars = opts?.minChars ?? MID_TURN_COMPACT_MIN_CHARS;
  const limit = messages.length - keepRecent;
  if (limit <= 0) {
    return null;
  }
  let startIndex = -1;
  let endIndex = -1;
  let charCount = 0;
  for (let index = 0; index < limit; index += 1) {
    const message = messages[index];
    if (!isSummarizable(message)) {
      break;
    }
    if (startIndex < 0) {
      startIndex = index;
    }
    endIndex = index;
    charCount += message.textLength;
  }
  if (startIndex < 0 || charCount < minChars) {
    return null;
  }
  return { startIndex, endIndex, charCount };
}
