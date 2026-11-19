/**
 * chatContinuationCore — 输出续写的纯函数部分。
 *
 * 覆盖两类续写场景：
 *  1. max_tokens 截断续写：主循环检测 finishReason==='length' 时，以「既有产出 + 继续指令」重建流续写；
 *  2. transient 断流续写：流中途被网关/传输层截断（premature close / HTTP2 reset 等）且已有
 *     已提交可见文本时，以「历史 + 本步半截文本 + 断流续写指令」重建流续跑（不整轮重放，防重复输出）。
 * 本模块提供续写轮数上限常量、两类续写的消息构造（抽纯函数便于单测）；
 * 重建流与事件消费在 ideChatService 主循环。
 */

import type { ModelMessage } from 'ai';

/** 续写轮数上限（单轮最多追加 3 次续写，防 Provider 异常时无限循环） */
export const IDE_CHAT_CONTINUATION_MAX = 3;

/** 续跑启动守卫输入 */
export interface IdeTurnHistoryGuardInput {
  /** 发起轮次时线程是否仍存在 */
  threadExists: boolean;
  /** 线程历史消息条数 */
  historyLength: number;
}

/**
 * 判断本轮是否具备可发送的历史消息。
 * 线程被删除或历史为空时不得调用 provider（否则会以空 messages 触发无效请求）。
 * @param input 守卫输入
 * @returns 线程存在且历史非空时为 true
 */
export function canStartIdeTurnWithHistory(input: IdeTurnHistoryGuardInput): boolean {
  return input.threadExists && input.historyLength > 0;
}

/** 续写继续指令（要求从截断处接着写、不重复已有内容；导出供 Service 层作目录 fallback） */
export const CONTINUATION_INSTRUCTION =
  '你上一次的输出因长度限制被截断。请从中断处直接继续输出剩余内容，不要重复任何已输出内容，不要重新开始，也不要附加解释。';

/** 续写增量结算结果（已投喂字符游标与本次需要追加的增量文本） */
export interface ContinuationDelta {
  /** 本次需要投喂给模型的增量文本 */
  text: string;
  /** 投喂后的游标（累计已投喂字符数，供下一轮续写切分） */
  sentChars: number;
}

/**
 * 结算续写增量：从累计产出中切出尚未投喂的部分
 *
 * 续写轮的历史里已经带着上一轮投喂过的 assistant 产出，若再次整段投喂累计正文，
 * 同一段内容会在请求里出现两次（模型据此复读、上下文 token 翻倍）。
 * 因此按游标切分：只投喂自上次续写以来新增的部分。
 *
 * @param fullText 本轮累计产出正文（textAcc.text）
 * @param alreadySentChars 已投喂字符数（首轮续写为 0）
 * @returns 增量文本与推进后的游标
 */
export function resolveContinuationDelta(
  fullText: string,
  alreadySentChars: number,
): ContinuationDelta {
  // info 游标越界（正文被改写/回退到更短）按从头投喂处理：宁可多投一次也不能停驻不动
  const sent =
    Number.isFinite(alreadySentChars) && alreadySentChars > 0
      ? Math.floor(alreadySentChars)
      : 0;
  const start = sent > fullText.length ? 0 : sent;
  return { text: fullText.slice(start), sentChars: fullText.length };
}

/**
 * 构造续写轮消息：发往模型的历史 + 已有产出（assistant）+ 继续指令（user）
 * @param messages 首轮发往模型的完整消息数组
 * @param continuationText 首轮已产出的文本（textAcc 累计）
 * @param instruction 继续指令文案（可选，默认内置文案；目录覆盖由 Service 层注入）
 */
export function buildContinuationMessages(
  messages: ModelMessage[],
  continuationText: string,
  instruction: string = CONTINUATION_INSTRUCTION,
): ModelMessage[] {
  // info 增量为空白时不追加空 assistant 消息（部分 provider 拒绝空内容消息）
  const hasDelta = continuationText.trim().length > 0;
  return [
    ...messages,
    // info 已有产出作为 assistant 消息（截断正文，模型据此衔接）
    ...(hasDelta ? [{ role: 'assistant' as const, content: continuationText }] : []),
    // info 继续指令作为 user 消息（触发模型从截断处续写）
    { role: 'user', content: instruction },
  ];
}

/** transient 断流续写指令基础文案（含「不要重复」约束，防模型整段重述） */
export const STREAM_DROP_CONTINUE_INSTRUCTION =
  '连接在你上次输出中途断开：上方文本已在中断处截断（可能停在半句话）。请严格从中断处直接继续输出剩余内容，不要重复、复述或总结已输出内容，不要附加解释。';

/**
 * 构造断流续写指令（叠加尝试次数，供模型感知剩余预算）
 * @param attempt 第几次续接（从 1 起）
 * @param maxAttempts 续接上限
 */
export function buildStreamDropContinueInstruction(attempt: number, maxAttempts: number): string {
  return `${STREAM_DROP_CONTINUE_INSTRUCTION}（第 ${attempt}/${maxAttempts} 次续接）`;
}

/**
 * 构造断流续写轮消息：历史 + 已完成步骤产出（prior）+ 本步半截文本（assistant）+ 断流续写指令（user）
 * 半截文本为空时不追加空 assistant 消息（空消息会被部分 provider 拒绝），
 * 模型仅凭历史末尾与指令继续。
 * @param messages 发往模型的历史消息数组（不含本轮产出）
 * @param priorMessages 本轮已失败流中已完成步骤的产出（error 时通常为空数组）
 * @param partialStepText 本步已提交但未完成的半截文本
 * @param instruction 断流续写指令（由 buildStreamDropContinueInstruction 构造）
 */
export function buildStreamDropContinueMessages(
  messages: ModelMessage[],
  priorMessages: ModelMessage[],
  partialStepText: string,
  instruction: string,
): ModelMessage[] {
  const partial = partialStepText.trim() ? partialStepText : '';
  return [
    ...messages,
    ...priorMessages,
    ...(partial ? [{ role: 'assistant' as const, content: partial }] : []),
    { role: 'user' as const, content: instruction },
  ];
}

/** 畸形工具调用续跑上限（每 prompt 上限 3 次，防异常重试无限循环） */
export const MALFORMED_FUNCTION_CALL_MAX_RETRIES = 3;

/**
 * 畸形工具调用错误识别（模型服务以错误码拒绝文本化调用时的错误文本形态）：
 * 模型服务拒绝把工具调用「写成文本」（Gemini MALFORMED_FUNCTION_CALL 等）——
 * 调用未执行、无需回滚，保留失败产出并附纠正指令续跑即可。
 * 兼容结构化分类码形态：分类路径下错误文本是中文文案（「AI 返回格式异常」），
 * 须同时识别 AIRUNTIME_MALFORMED_RESPONSE 码（evt.code 前缀合并文本）。
 * @param errorText 错误码 + 消息合并文本
 */
export function isMalformedFunctionCallError(errorText: string): boolean {
  return /\bmalformed.?function.?call\b/i.test(errorText) || /\bAIRUNTIME_MALFORMED_RESPONSE\b/i.test(errorText);
}

/** 畸形工具调用纠正指令基础文案（重发原生 function call、禁止文本转述） */
export const MALFORMED_FUNCTION_CALL_INSTRUCTION =
  '上一轮的工具调用被模型服务拒绝：调用是畸形的，未被执行。以文本写出的调用（代码块、call:xxx、tool_code 等）都不是真正的调用。请立刻通过原生 function-calling 接口重新发起原定调用，参数为符合工具 schema 的 JSON 对象；不要输出解释，不要复述。';

/**
 * 构造畸形工具调用纠正指令（叠加尝试次数）
 * @param attempt 第几次纠正（从 1 起）
 * @param maxAttempts 上限
 */
export function buildMalformedFunctionCallInstruction(attempt: number, maxAttempts: number): string {
  return `${MALFORMED_FUNCTION_CALL_INSTRUCTION}（第 ${attempt}/${maxAttempts} 次纠正）`;
}

/** 原生续跑判定视角下的会话消息 */
export interface NativeResumeTurnMessage {
  /** 消息角色 */
  role: 'user' | 'assistant' | 'system' | 'tool';
  /** 可见正文（空串表示无正文） */
  text: string;
  /** 是否包含工具调用 */
  hasToolCall: boolean;
  /** 是否参与对话回放（后台结果/压缩卡片等旁注为 false） */
  conversational: boolean;
  /** 是否携带附件 parts（纯图片/文件提问没有正文，仍是真实 prompt） */
  hasParts?: boolean;
}

/** 原样续跑计划：丢弃截断尾部后直接续跑原始 prompt（不新增用户消息） */
export interface NativeTurnResumePlan {
  /** 计划类型 */
  kind: 'resume';
  /** 待续跑 prompt 在消息数组中的下标 */
  promptIndex: number;
  /** 待续跑 prompt 正文（可空：纯附件提问） */
  promptText: string;
  /** 需从上下文丢弃的截断助手轮下标 */
  dropIndexes: number[];
}

/** 合成续跑计划：无待回答 prompt 或上轮已有产出 */
export interface SyntheticTurnContinuePlan {
  /** 计划类型 */
  kind: 'continue';
}

/** 续跑决策 */
export type NativeTurnResumeDecision = NativeTurnResumePlan | SyntheticTurnContinuePlan;

/**
 * 判定助手轮是否为中断截断（无正文且无工具调用）
 * 截断轮不携带任何产出，provider 不会回放，可从活动上下文安全丢弃。
 * @param message 续跑视角消息
 */
export function isCutOffAssistantTurn(message: NativeResumeTurnMessage): boolean {
  return (
    message.role === 'assistant' &&
    message.conversational &&
    !message.hasToolCall &&
    message.text.trim().length === 0
  );
}

/**
 * 规划用户「继续」的原生续跑方式
 *
 * 口径：
 * - 末尾连续的中断截断助手轮先从上下文剥离；
 * - 剥离后最近一条对话消息是用户 prompt（含纯附件提问）→ 原样续跑该 prompt，不追加用户消息；
 * - 上轮已有正文或工具产出 → 回落合成续跑指令，避免重复回答。
 *
 * @param messages 会话消息（按时间顺序）
 * @returns 原生续跑计划或合成续跑回落
 */
export function planNativeTurnResume(
  messages: readonly NativeResumeTurnMessage[],
): NativeTurnResumeDecision {
  // info 只分析参与对话回放的消息，旁注消息既不参与判定也不被丢弃
  const conversational: Array<{ message: NativeResumeTurnMessage; index: number }> = [];
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (message.conversational) {
      conversational.push({ message, index });
    }
  }
  // info 从尾部剥离连续截断助手轮
  const dropIndexes: number[] = [];
  let cursor = conversational.length - 1;
  while (cursor >= 0) {
    const current = conversational[cursor];
    if (!isCutOffAssistantTurn(current.message)) {
      break;
    }
    dropIndexes.unshift(current.index);
    cursor -= 1;
  }
  // info 向前寻找最近一条用户 prompt；遇到有产出的助手轮说明已被回答
  for (let scan = cursor; scan >= 0; scan -= 1) {
    const current = conversational[scan];
    const message = current.message;
    if (message.role === 'assistant') {
      if (isCutOffAssistantTurn(message)) {
        continue;
      }
      return { kind: 'continue' };
    }
    if (message.role === 'user') {
      const promptText = message.text.trim();
      // info 纯附件提问无正文但仍是未回答 prompt：原样续跑，不合成「继续」指令
      if (promptText || message.hasParts === true) {
        return {
          kind: 'resume',
          promptIndex: current.index,
          promptText,
          dropIndexes,
        };
      }
    }
  }
  return { kind: 'continue' };
}

/**
 * 按原生续跑计划得到续跑上下文
 *
 * 只剔除截断助手轮，保留原始 prompt 原样在历史中：不新增用户消息，也不重写上一轮内容。
 *
 * @param messages 会话消息（按时间顺序）
 * @param plan 原生续跑计划
 * @returns 续跑上下文（无丢弃时返回原引用）
 */
export function buildNativeResumeMessages<T>(
  messages: readonly T[],
  plan: NativeTurnResumePlan,
): readonly T[] {
  if (plan.dropIndexes.length === 0) {
    return messages;
  }
  const dropIndexes = new Set(plan.dropIndexes);
  return messages.filter((_message, index) => !dropIndexes.has(index));
}
