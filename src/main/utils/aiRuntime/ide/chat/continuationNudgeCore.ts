/**
 * continuationNudgeCore — 续跑提示词装配纯核心
 *
 * 按续跑原因选择对应提示词文本（目录键文本由调用方注入），并追加
 * 「Attempt #n/maxRetries」阶梯标注；未完成 todo 原因附带待办清单供模型续推。
 * 零运行时依赖，供 chatRpc 与单测共享。
 */

import type { ContinuationReason } from './continuationCore';

/** 各续跑原因对应的提示词文本（调用方从提示词目录解析后注入） */
export interface ContinuationNudgeTexts {
  /** 传输截断自愈续跑（上条回复因网络中断被截断，从中断处继续） */
  transportTruncated: string;
  /** provider pause_turn 非终止停止后的接续续跑 */
  pausedTurn: string;
  /** 无工具调用且无正文的 idle 续跑 */
  emptyStop: string;
  /** judge 判定「声称要做却停住」的续跑 */
  unexpectedStop: string;
  /** 步数耗尽（预算）后的续跑 */
  budget: string;
  /** 计划模式本轮未提交草稿/未提问的续跑（可选，缺省回退空停文本） */
  planDecision?: string;
  /** 末轮正文含内联 edit 载荷（未真正调用 edit 工具）的续跑 */
  inlineEdit: string;
  /** 存在未完成 todo 的续跑 */
  unfinishedTodo: string;
  /** 用户显式「继续」的续跑 */
  manualContinue: string;
}

/** 续跑提示词装配入参 */
export interface BuildContinuationNudgeParams {
  /** 续跑原因（命中优先级见 continuationCore） */
  reason: ContinuationReason;
  /** 已续跑轮次（本轮为第 round 次续跑） */
  round: number;
  /** 续跑上限 */
  maxRounds: number;
  /** 各原因提示词文本 */
  texts: ContinuationNudgeTexts;
  /** 附加纠正文本（如 provider 标记泄漏的具体说明） */
  extraText?: string;
  /** 未完成 todo 内容（仅 unfinished-todo 原因附带） */
  unfinishedTodos?: readonly string[];
}

/** 按原因取基础提示词文本 */
export function pickContinuationNudgeText(
  reason: ContinuationReason,
  texts: ContinuationNudgeTexts,
): string {
  switch (reason) {
    case 'transport-truncated':
      return texts.transportTruncated;
    case 'paused-turn':
      return texts.pausedTurn;
    case 'empty-stop':
      return texts.emptyStop;
    case 'unexpected-stop':
      return texts.unexpectedStop;
    case 'budget':
      return texts.budget;
    case 'plan-decision':
      return texts.planDecision || texts.emptyStop;
    case 'inline-edit':
      return texts.inlineEdit;
    case 'unfinished-todo':
      return texts.unfinishedTodo;
    case 'manual-continue':
      return texts.manualContinue;
    default:
      return texts.emptyStop;
  }
}

/**
 * 装配续跑提示词：`<system-injection>` 包裹 + 基础文本 + （未完成 todo 原因）待办清单 + 阶梯标注。
 * 待办清单取内容前 20 条，防超长 todo 表撑爆提示词。
 */
export function buildContinuationNudge(params: BuildContinuationNudgeParams): string {
  const base = pickContinuationNudgeText(params.reason, params.texts).trim();
  const lines: string[] = ['<system-injection>', base];
  // info 附加纠正文本（如 DSML 标记泄漏的具体失败说明）
  const extraText = params.extraText?.trim();
  if (extraText) {
    lines.push(extraText);
  }
  if (params.reason === 'unfinished-todo' && params.unfinishedTodos && params.unfinishedTodos.length > 0) {
    const list = params.unfinishedTodos.slice(0, 20).map((item) => `- ${item}`).join('\n');
    lines.push(`Unfinished tasks:\n${list}`);
  }
  lines.push(`Attempt #${params.round}/${params.maxRounds}`);
  lines.push('</system-injection>');
  return lines.join('\n');
}
