/**
 * unexpectedStopNudgeCore — 意外停续跑 nudge 的一次性门控纯核心。
 *
 * 目标：同一意外停序列只 judge 一次。首次判定为「声称要做却停住」后派发续跑 nudge，
 * 下一轮若给出可见正文且无工具调用，即视为模型对 nudge 的最终答复，不再重复 judge，
 * 避免连续 no-op 文本轮无限链式续跑。若续跑轮真正调用了工具，则重置门控，后续文本停可重新判定。
 *
 * 职责边界：只维护单线程的一次性门控状态，不读设置、不派发轮次、不调用 judge。
 */

/** 意外停 nudge 一次性门控状态 */
export interface UnexpectedStopNudgeState {
  /** 当前意外停序列是否已派发过 nudge */
  nudged: boolean;
}

/** 单轮观测：完成形态与是否发生工具调用 */
export interface UnexpectedStopJudgeObservation {
  /** 本轮结束形态 */
  completion: 'empty-stop' | 'text-stop' | 'tool-loop-end';
  /** 本轮是否发生工具调用 */
  hadToolCalls: boolean;
}

/** 续跑承诺短语（未来时/继续意图；仅用于文本尾部，降低误判） */
const CONTINUATION_PROMISE =
  /(?:\bI(?:'ll| will| am going to|'m going to)\b|\bNext,? I\b|\bThen I(?:'ll| will)\b|\bLet me (?!know\b)|\bNow I(?:'ll| will)\b|(?:接下来|下面|现在|然后|我将|我会|我马上|让我|我来|继续)(?:会|要|将|去|来|开始|继续|执行|调用|运行|修改|实现|处理|检查|验证))/i;

/** 完成态收尾短语（出现时视为已收尾，不触发兜底续跑） */
const COMPLETION_TAIL = /(?:完成|已完成|搞定|全部完成|done|finished|completed)\s*[。.!！?？]?\s*$/i;

/**
 * 判断文本是否以“承诺继续”收尾（确定性兜底，仅看尾部窗口）。
 * @param text 末轮正文
 * @returns 命中承诺继续时 true
 */
export function detectContinuationPromise(text: string): boolean {
  const tail = text.trimEnd().slice(-240);
  if (!tail) {
    return false;
  }
  // info 明确的完成态收尾不视为承诺继续
  if (COMPLETION_TAIL.test(tail)) {
    return false;
  }
  return CONTINUATION_PROMISE.test(tail);
}

/** 创建空门控状态 */
export function createUnexpectedStopNudgeState(): UnexpectedStopNudgeState {
  return { nudged: false };
}

/** 清空门控状态（用户新消息 / 中止 / 线程清理时调用） */
export function resetUnexpectedStopNudgeState(state: UnexpectedStopNudgeState): void {
  state.nudged = false;
}

/** 标记已为当前意外停序列派发 nudge */
export function markUnexpectedStopNudgeDispatched(state: UnexpectedStopNudgeState): void {
  state.nudged = true;
}

/**
 * 判断本轮文本停是否还需要执行意外停 judge。
 *
 * - 有工具调用：本轮已实际推进，重置门控并返回 false（调用方不会在工具轮走 judge）。
 * - 已派发 nudge 后的可见文本停：视为最终答复，消费门控并返回 false。
 * - 已派发 nudge 后的空停：交给空停预算处理，消费门控并返回 false。
 * - 其余情况返回 true。
 */
export function shouldJudgeUnexpectedStop(
  state: UnexpectedStopNudgeState,
  observation: UnexpectedStopJudgeObservation,
): boolean {
  // info 工具轮已产生真实进展，重置一次性门控，后续文本停可重新判定
  if (observation.hadToolCalls) {
    state.nudged = false;
    return false;
  }
  // info nudge 后的可见文本就是模型对 nudge 的最终答复，不再重复 judge
  if (state.nudged && observation.completion === 'text-stop') {
    state.nudged = false;
    return false;
  }
  // info nudge 后若为空停，交给空停预算，避免重复 judge 链
  if (state.nudged && observation.completion === 'empty-stop') {
    state.nudged = false;
    return false;
  }
  return true;
}
