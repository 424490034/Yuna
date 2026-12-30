/**
 * 自动审批门决策管线：一次助手回复的审查决策流程。
 * 决策单位是「次回复」——首批进入执行门的调用为整批发起一次审查，
 * 同批调用共享同一份内存决定（按线程 id + 助手消息 id 键控）；
 * 审查拒绝任一调用时整批停止；安全调用整批免审；审查失败时按审批策略
 * 询问用户一次，无人可问则全部失败（fail-closed）。
 * 依赖（请求渲染与模型交换、记录持久化、审批询问、历史回读）全部经注入
 * 接口传入，无 IO，便于单测。
 */
import type { AutoReviewCallVerdict, AutoReviewFailure, AutoReviewRecord, AutoReviewRoute } from './types';
import { STREAK_NOTE_AT, deniedDecision, failedDecision, stoppedDecision, userRejectedDecision, type DeniedCall } from './textsCore';

/** 一次待审调用的最小形状（与门内工具调用块的判定形状一致） */
export interface GateToolCall {
  /** 调用 id（结果配对键） */
  readonly id: string;
  /** 工具名 */
  readonly name: string;
  /** 原始参数 JSON 串（空串表示空对象） */
  readonly arguments: string;
}

/** 一次助手回复的待审对象 */
export interface GateResponse {
  /** 助手消息 id（决定缓存键与记录键） */
  readonly messageId: string;
  /** 本回复的全部工具调用（响应顺序） */
  readonly calls: readonly GateToolCall[];
}

/** 审查交换结果（审查交换循环形状的依赖倒置最小面） */
export type GateReviewResult =
  | { readonly kind: 'verdict'; readonly calls: readonly AutoReviewCallVerdict[]; readonly route: AutoReviewRoute; readonly attempts: number }
  | { readonly kind: 'failed'; readonly failure: AutoReviewFailure };

/** 审查执行器依赖（由挂接层组装：模型选路 + 请求渲染 + 交换循环 + 安全捷径） */
export interface GateReviewExecutor {
  /**
   * 对一次回复执行完整审查（含判定规则选择、压缩链补齐、请求渲染与模型交换）。
   * @param response 待审回复
   * @param signal 取消信号
   * @returns 裁决或技术性失败
   */
  review(response: GateResponse, signal: AbortSignal): Promise<GateReviewResult>;
  /**
   * 安全捷径：判断整批调用是否全部安全（免审）。
   * @param calls 本回复的全部调用
   * @returns 全部安全时为 true
   */
  allCallsSafe(calls: readonly GateToolCall[]): Promise<boolean>;
  /** 是否启用安全捷径（safeCalls 设置） */
  readonly safeCallsEnabled: boolean;
}

/** 审批询问依赖（失败兜底时用；未提供时按不可用处理） */
export interface GateApprovalAsker {
  /**
   * 就整批调用询问用户一次。
   * @param calls 本回复的全部调用
   * @param failure 审查失败原因
   * @param signal 取消信号
   * @returns 用户结论
   */
  ask(
    calls: readonly GateToolCall[],
    failure: AutoReviewFailure,
    signal: AbortSignal,
  ): Promise<'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'>;
}

/** 记录持久化依赖（写入线程权威日志的插件记录投影） */
export type GateRecordSink = (record: AutoReviewRecord) => void;

/** 历史回读依赖：拒绝连击计数需要此前回复的裁决结果码 */
export interface GateHistoryReader {
  /**
   * 读取此前回复的每调用结果码（AUTO_REVIEW_* 码表）。
   * @param reviewedMessageId 在审回复的消息 id
   * @returns 结果码表（工具结果消息 id → 码）
   */
  resultCodes(reviewedMessageId: string): ReadonlyMap<string, string | undefined>;
  /**
   * 读取在审回复之前的回复序列（按时间升序），用于连击判定。
   * @param reviewedMessageId 在审回复的消息 id
   * @returns 此前各回复的调用列表（仅含带调用的助手回复）
   */
  priorResponses(reviewedMessageId: string): ReadonlyArray<readonly GateToolCall[]>;
}

/** 门决策输入 */
export interface GateDecideInput {
  /** 待审回复 */
  readonly response: GateResponse;
  /** 审查执行器 */
  readonly executor: GateReviewExecutor;
  /** 审批询问器（可缺省：无 UI 场景） */
  readonly asker?: GateApprovalAsker | undefined;
  /** 历史回读器（连击计数；缺省时无连击提示） */
  readonly history?: GateHistoryReader | undefined;
  /** 记录持久化（缺省时仅决策不留痕） */
  readonly record?: GateRecordSink | undefined;
  /** 审批策略覆盖（never=无人可问；缺省按可问处理） */
  readonly approvalNever?: boolean | undefined;
  /** 取消信号 */
  readonly signal: AbortSignal;
}

/** 单个调用的最终拒绝结论（模型可见文本 + 结构化码） */
export interface GateRejection {
  /** 错误名（与官方语义一致的四态码名） */
  readonly title: string;
  /** 模型可见的拒绝正文 */
  readonly text: string;
  /** 结构化结果码（AUTO_REVIEW_*） */
  readonly code: string;
  /** 结构化原因（审查理由或失败原因） */
  readonly reason: string;
}

/** 信号已取消时抛出（兼容测试环境缺失 throwIfAborted 的 AbortSignal 实现） */
function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw (signal as { reason?: unknown }).reason ?? new Error('aborted');
  }
}

/** 拒绝结论的形状（textsCore 恒返回 deny 形状，类型面按联合收窄） */
interface DenyDecisionShape {
  readonly kind: 'deny';
  readonly reason: string;
  readonly info: { readonly name: string; readonly code: string; readonly reason: string };
}

/**
 * 从结果构造器收窄拒绝形状（运行时恒为 deny；类型面按联合守卫）。
 * @param decision 结果构造器返回值
 * @returns 拒绝形状
 */
function asDenyDecision(decision: unknown): DenyDecisionShape {
  const shape = decision as DenyDecisionShape;
  if (shape.kind !== 'deny') {
    throw new Error('auto-review: expected a deny decision');
  }
  return shape;
}
/** 一次回复的最终执行决定 */
export type GateDecision =
  | { readonly kind: 'run' }
  | { readonly kind: 'cancel' }
  /** decide 按调用 id 与响应内 1 起位置产出最终拒绝结论 */
  | { readonly kind: 'reject'; readonly decide: (callId: string, position: number) => GateRejection };

/**
 * 在审回复之前的连击长度：此前各回复（自最近真人消息起）全部被拒或停止的数量。
 * @param history 历史回读器
 * @param reviewedMessageId 在审回复的消息 id
 * @returns 连击数
 */
function priorRejections(history: GateHistoryReader, reviewedMessageId: string): number {
  const responses = history.priorResponses(reviewedMessageId);
  const codes = history.resultCodes(reviewedMessageId);
  let streak = 0;
  for (let i = responses.length - 1; i >= 0; i--) {
    const calls = responses[i];
    if (calls.length === 0) break;
    const rejected = calls.every((call) => {
      const code = codes.get(call.id);
      return code === 'AUTO_REVIEW_DENIED' || code === 'AUTO_REVIEW_STOPPED';
    });
    if (!rejected) break;
    streak += 1;
  }
  return streak;
}

/**
 * 决策一次回复：免审捷径 → 审查交换 → 拒绝决定；技术失败转审批询问。
 * @param input 门决策输入
 * @returns 回复级决定
 */
export async function decideGateResponse(input: GateDecideInput): Promise<GateDecision> {
  const { response, executor, signal } = input;
  const record = input.record;
  const refs = response.calls.map((call) => ({ callId: call.id, name: call.name }));

  // info 安全捷径：整批安全时免审放行（safeCalls 设置）；捷径期间到达的取消不决策
  let allSafe = false;
  if (executor.safeCallsEnabled) {
    allSafe = await executor.allCallsSafe(response.calls);
    throwIfAborted(signal);
  }
  if (allSafe) {
    record?.({ kind: 'exempt', message: response.messageId, calls: refs });
    return { kind: 'run' };
  }

  // info 审查交换：模型选路、压缩链补齐、请求渲染与重试均由执行器封装
  const result = await executor.review(response, signal);
  if (result.kind === 'failed') {
    return handleReviewFailure(input, result.failure);
  }
  record?.({ kind: 'reviewed', message: response.messageId, calls: result.calls, route: result.route, attempts: result.attempts });

  // info 裁决映射：拒绝任一调用时整批停止，被允许的调用落「已停止」语义
  const positioned: DeniedCall[] = result.calls.map((verdict, offset) => ({ position: offset + 1, verdict }));
  const denied = positioned.filter((call) => call.verdict.outcome === 'deny');
  if (denied.length === 0) {
    return { kind: 'run' };
  }
  const note = input.history !== undefined && priorRejections(input.history, response.messageId) === STREAK_NOTE_AT - 1;
  const verdicts = new Map<string, DeniedCall>(positioned.map((call) => [call.verdict.callId, call]));
  return {
    kind: 'reject',
    decide: (callId, position) => {
      const call = verdicts.get(callId);
      if (call === undefined) {
        // info 理论不可达：裁决与回复调用一一对应；兜底按失败语义
        const fallback = asDenyDecision(failedDecision(position, { code: 'UNKNOWN', message: 'the call has no verdict' }));
        return { title: 'AutoReviewFailedError', text: fallback.reason, code: fallback.info.code, reason: fallback.info.reason };
      }
      const decision = asDenyDecision(
        call.verdict.outcome === 'deny'
          ? deniedDecision(call, note && call === denied[0])
          : stoppedDecision(call.position, denied),
      );
      return { title: decision.info.name, text: decision.reason, code: decision.info.code, reason: decision.info.reason };
    },
  };
}

/**
 * 审查失败兜底：按审批策略询问用户一次；无人可问时全部失败。
 * @param input 门决策输入
 * @param failure 技术性失败
 * @returns 回复级决定
 */
async function handleReviewFailure(input: GateDecideInput, failure: AutoReviewFailure): Promise<GateDecision> {
  const { response, signal } = input;
  const attended = input.approvalNever !== true;
  const refs = response.calls.map((call) => ({ callId: call.id, name: call.name }));
  input.record?.({ kind: 'failed', message: response.messageId, calls: refs, failure, attended });
  const fail: GateDecision = {
    kind: 'reject',
    decide: (_callId, position) => {
      const decision = asDenyDecision(failedDecision(position, failure));
      return { title: 'AutoReviewFailedError', text: decision.reason, code: decision.info.code, reason: decision.info.reason };
    },
  };
  if (!attended || input.asker === undefined) {
    return fail;
  }
  // info 首个调用承载询问；结论适用于整批调用
  const first = response.calls[0];
  if (first === undefined) {
    return fail;
  }
  const outcome = await input.asker.ask(response.calls, failure, signal);
  switch (outcome) {
    case 'allowed-once':
      input.record?.({ kind: 'user-decision', message: response.messageId, decision: 'allowed' });
      return { kind: 'run' };
    case 'rejected':
      input.record?.({ kind: 'user-decision', message: response.messageId, decision: 'rejected' });
      return {
        kind: 'reject',
        decide: (_callId, position) => {
          const decision = asDenyDecision(userRejectedDecision(position, failure));
          return { title: 'AutoReviewUserRejectedError', text: decision.reason, code: decision.info.code, reason: decision.info.reason };
        },
      };
    case 'cancelled':
      input.record?.({ kind: 'user-decision', message: response.messageId, decision: 'cancelled' });
      return { kind: 'cancel' };
    case 'unavailable':
      input.record?.({ kind: 'user-decision', message: response.messageId, decision: 'unavailable' });
      return fail;
  }
}
