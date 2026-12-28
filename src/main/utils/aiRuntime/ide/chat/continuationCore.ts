/**
 * continuationCore — 通用「进行中续跑」判定纯核心
 *
 * 判定链（全部满足才续跑）：
 * 1. 开关开启且非 Goal active（Goal 模式走既有 goal 续跑路径，二者互斥）；
 * 2. 线程完全空闲（非运行中 / 无 pending 用户输入 / 无运行中后台任务 / 无待派发后续轮 /
 *    无活跃子代理 / 无挂起交互门）；
 * 3. 未达自动续跑上限 N（用户消息之间重置）；
 * 4. 本轮「疑似未完成」——机器可判定信号优先：
 *    pause_turn（provider 非终止停止）> empty-stop（无工具调用且无正文）> 步数耗尽（预算）
 *    > unexpected-stop judge 判定 > 未完成 todo。
 *
 * 零运行时依赖，供 chatRpc 与单测共享。
 */

/** 结束边界一轮的完成形态 */
export type TurnCompletionKind =
  /** 无工具调用且无有效正文（空停：声称要做却停住） */
  | 'empty-stop'
  /** 无工具调用但有正文（正常文本收尾，是否未完由 unexpected-stop judge 判定） */
  | 'text-stop'
  /** 含工具调用（工具循环自然收尾或步数耗尽） */
  | 'tool-loop-end';

/** 结束边界富信号（ideChatService 轮末产出，chatRpc 续跑判定输入） */
export interface TurnCompletionSignal {
  /** 轮次终态（仅 completed 参与续跑判定） */
  outcome: 'completed' | 'failed' | 'aborted';
  /** 末步 finishReason（'tool-calls' = 步数耗尽） */
  finishReason?: string;
  /** 本轮会话模式（plan/agent 等）：计划模式轮末决策判定输入 */
  mode?: string;
  /** 本轮实际调用的工具名：计划模式是否已提交草稿/提问的判定输入 */
  toolNames?: readonly string[];
  /** 本轮是否发生过工具调用（按工具调用数量判定，不按 finishReason） */
  hadToolCalls: boolean;
  /** 本轮工具调用数量（长任务进度观测） */
  toolCallCount?: number;
  /** 本轮工具调用签名（名称 + 参数，长任务重复调用观测） */
  toolCallSignature?: string;
  /** 本轮阻塞型协调等待次数（wait/wait_agent；长任务有进展，不计无进展） */
  blockingWaitCount?: number;
  /** 末轮 assistant 扁平正文（unexpected-stop judge 输入） */
  assistantText: string;
  /** 本轮正文流是否检出并剥离了协议泄漏（DSML 纠正判定） */
  protocolLeakDetected?: boolean;
  /** 本轮流 stall 次数（chunk 间隔超阈值的次数；轮末循环护栏输入） */
  stallCount?: number;
  /** 本轮是否命中思考内容重复检测（轮末循环护栏输入） */
  thinkingLoopDetected?: boolean;
  /** 本轮是否发生轮内压缩死路停驻（死路状态下不自动续跑） */
  midTurnDeadEnd?: boolean;
  /** 本轮因传输类瞬态错误截断（已有可见产出按正常完成收尾，自愈续跑从中断处继续） */
  transportTruncated?: boolean;
  /** provider 原始 finish reason（如 pause_turn：非终止停止，需续跑接续） */
  rawFinishReason?: string;
  /** 本轮请求标识（失败轮与空停定位） */
  requestId?: string;
  /** 实际服务模型 id */
  modelId?: string;
  /** 实际服务 provider */
  provider?: string;
  /** 最近一次模型请求的分段耗时（毫秒） */
  laps?: Record<string, number>;
  /** 轮末续跑意图外发（轮末 hook 消费方可感知的 willContinue：存在续跑意图且未超 deadline 时为 true） */
  willContinue?: boolean;
}

/**
 * 分类结束边界完成形态：
 * 含工具调用 → tool-loop-end；否则按是否有正文区分 text-stop / empty-stop。
 */
export function classifyTurnCompletion(signal: TurnCompletionSignal): TurnCompletionKind {
  if (signal.hadToolCalls) {
    return 'tool-loop-end';
  }
  return signal.assistantText.trim().length > 0 ? 'text-stop' : 'empty-stop';
}

/**
 * 空停轮判定：无工具调用且无有效正文。
 * 此类轮无产出价值，续跑前应丢弃（不落库），避免空 assistant 轮污染历史与计量。
 */
export function isEmptyStopTurn(signal: TurnCompletionSignal): boolean {
  return !signal.hadToolCalls && signal.assistantText.trim().length === 0;
}

/** 续跑原因（用于日志/事件展示与命中优先级） */
export type ContinuationReason =
  | 'transport-truncated'
  | 'paused-turn'
  | 'empty-stop'
  | 'budget'
  | 'plan-decision'
  | 'inline-edit'
  | 'unexpected-stop'
  | 'unfinished-todo'
  /** 用户显式「继续」且上轮已有产出：走隐藏续跑指令，不新插用户消息 */
  | 'manual-continue';

/** 续跑守卫上下文（判定输入面） */
export interface ContinuationGuardContext {
  /** 开关是否开启（设置项，默认开启） */
  enabled: boolean;
  /** Goal 模式 active：通用续跑让位（走 goal 续跑路径） */
  goalActive: boolean;
  /** 线程对话轮进行中 */
  isRunning: boolean;
  /** 有 pending 用户输入（快照末条为 user 消息，用户优先让位） */
  hasPendingUserInput: boolean;
  /** 有运行中后台任务未结算 */
  hasRunningAsyncJobs: boolean;
  /** 有待派发后续轮（含 steer）或在途派发泵 */
  hasPendingFollowUps: boolean;
  /** 有活跃子 Agent 任务 */
  hasActiveSubagent: boolean;
  /** 有挂起交互门（等用户响应） */
  hasPendingGate: boolean;
  /** 已自动续跑轮数（用户消息之间） */
  round: number;
  /** 自动续跑上限 */
  maxRounds: number;
  /** 结束边界完成形态 */
  completion: TurnCompletionKind;
  /** 末步 finishReason === 'tool-calls'（步数耗尽，预算续跑） */
  stepExhausted: boolean;
  /** 存在未完成 todo（pending/in_progress） */
  hasUnfinishedTodo: boolean;
  /** 计划模式本轮未提交草稿也未提问：需续跑提醒（可选，缺省不触发） */
  planAwaitingDecision?: boolean;
  /** 末轮正文含内联 edit 载荷（模型把 `*** Edit File…` 载荷当正文写出而非调用 edit 工具） */
  hasInlineEditPayload?: boolean;
  /** unexpected-stop judge 结论（undefined = 未判定 / 未配置 judge） */
  unexpectedStop: boolean | undefined;
  /** 本轮因传输类瞬态错误截断（已有可见产出按正常完成收尾，自愈续跑从中断处继续） */
  transportTruncated?: boolean;
  /** provider 原始 finish reason（pause_turn 表示非终止停止，需续跑接续） */
  rawFinishReason?: string;
}

/** 续跑判定结果 */
export interface ContinuationDecision {
  /** 是否续跑 */
  continue: boolean;
  /** 续跑原因（continue 为 true 时必填） */
  reason?: ContinuationReason;
}

/** 判定「本轮疑似未完成」并给出命中的最高优先原因（无命中返回 undefined） */
export function resolveContinuationReason(
  ctx: ContinuationGuardContext,
): ContinuationReason | undefined {
  // info 机器可判定信号优先：传输截断（自愈最高）> 暂停轮（pause_turn）> 空停 > 步数耗尽（预算）> 正文内联 edit 载荷 > judge 判定的意外停 > 未完成 todo
  if (ctx.transportTruncated === true) {
    return 'transport-truncated';
  }
  if (ctx.rawFinishReason === 'pause_turn') {
    return 'paused-turn';
  }
  if (ctx.completion === 'empty-stop') {
    return 'empty-stop';
  }
  if (ctx.stepExhausted) {
    return 'budget';
  }
  if (ctx.planAwaitingDecision === true) {
    return 'plan-decision';
  }
  if (ctx.hasInlineEditPayload === true) {
    return 'inline-edit';
  }
  if (ctx.unexpectedStop === true) {
    return 'unexpected-stop';
  }
  if (ctx.hasUnfinishedTodo) {
    return 'unfinished-todo';
  }
  return undefined;
}

/**
 * 续跑通道是否开放（不含「疑似未完成」判据）：
 * 开关开启 + 非 Goal active + 线程完全空闲（运行中/pending 输入/后台任务/后续轮/子代理/交互门
 * 任一齐活源未清空即关闭）+ 未达上限。判定原因前先过此门，避免无谓调用 judge。
 */
export function isContinuationChannelOpen(ctx: ContinuationGuardContext): boolean {
  if (!ctx.enabled || ctx.goalActive) {
    return false;
  }
  if (
    ctx.isRunning ||
    ctx.hasPendingUserInput ||
    ctx.hasRunningAsyncJobs ||
    ctx.hasPendingFollowUps ||
    ctx.hasActiveSubagent ||
    ctx.hasPendingGate
  ) {
    return false;
  }
  if (ctx.round >= ctx.maxRounds) {
    return false;
  }
  return true;
}

/**
 * 续跑守卫链判定：开关 / 互斥 / 齐活 / 上限 / 疑似未完成 全满足才续跑。
 * 任一齐活源未清空（运行中、pending 输入、后台任务、后续轮、子代理、交互门）即放弃。
 */
export function evaluateContinuation(
  ctx: ContinuationGuardContext,
): ContinuationDecision {
  if (!isContinuationChannelOpen(ctx)) {
    return { continue: false };
  }
  const reason = resolveContinuationReason(ctx);
  if (!reason) {
    return { continue: false };
  }
  return { continue: true, reason };
}

/**
 * 计划模式轮末是否等待决策：模式为 plan 且本轮未调用 plan_submit_draft / ask_plan_question。
 * @param input 模式与本轮工具名
 */
export function isPlanAwaitingDecision(input: {
  mode?: string;
  toolNames?: readonly string[];
}): boolean {
  if (input.mode !== 'plan') {
    return false;
  }
  const names = input.toolNames ?? [];
  return !names.includes('plan_submit_draft') && !names.includes('ask_plan_question');
}
