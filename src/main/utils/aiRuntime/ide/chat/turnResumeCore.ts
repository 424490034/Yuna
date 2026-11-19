/**
 * 原生续跑核心：判断用户「继续」时能否直接续跑未回答的原始 prompt。
 *
 * 口径：
 * - 末尾连续的空助手轮（无正文且无工具调用）视为中断截断，可从上下文丢弃；
 * - 丢弃后若最近一条对话消息是用户 prompt（含纯附件提问），说明该 prompt 未被回答 → 原样续跑；
 * - 上轮已有正文或工具产出 → 回落合成续跑指令（避免重复回答与空轮污染）。
 *
 * 判定实现收敛在 chatContinuationCore 的续跑纯核，本模块保留既有导出形态。
 */

import {
  isCutOffAssistantTurn,
  planNativeTurnResume,
  type NativeResumeTurnMessage,
  type NativeTurnResumeDecision,
  type NativeTurnResumePlan,
  type SyntheticTurnContinuePlan,
} from './chatContinuationCore';

/** 续跑视角下的会话消息 */
export type ResumeTurnMessage = NativeResumeTurnMessage;

/** 原样续跑计划：丢弃截断尾部后直接续跑原始 prompt */
export type NativeResumePlan = NativeTurnResumePlan;

/** 合成续跑计划：无待回答 prompt 或上轮已有产出 */
export type SyntheticContinuePlan = SyntheticTurnContinuePlan;

/** 续跑计划 */
export type TurnResumePlan = NativeTurnResumeDecision;

/**
 * 判定助手轮是否为中断截断（无正文且无工具调用）。
 * @param message 续跑视角消息
 */
export function isCutOffAssistantMessage(message: ResumeTurnMessage): boolean {
  return isCutOffAssistantTurn(message);
}

/**
 * 规划用户「继续」动作的续跑方式。
 * @param messages 会话消息（按时间顺序）
 * @returns 原样续跑计划或合成续跑回落
 */
export function resolveTurnResumePlan(
  messages: readonly ResumeTurnMessage[],
): TurnResumePlan {
  return planNativeTurnResume(messages);
}
