/**
 * IDE 工具门的自动审批挂接点：一次回复的批首调用发起整批审查决定，
 * 同批调用共享同一内存决定；拒绝时按调用 id 落到具体调用。
 * 决定缓存按线程 id + 助手消息 id 键控，turn 边界（step/end、turn/end 事件）
 * 清理。本模块是挂接层，供 ideChatService 官方工具门在交互门之前薄调用。
 */
import type { GateDecision, GateResponse, GateToolCall } from './autoReviewGateCore';
import { decideResponseAutoReview, recordAutoReview } from './autoReviewWiring';
import { getDshAgentFacade } from '../../plugins/cordis/services/dshSessionCompat';
import { aiLogger } from '../../../../logger';

/**
 * 自动审批是否对线程生效（挂接开关；一期默认启用，渲染层设置后续接入）。
 * @param threadId 线程 id
 * @returns 生效时为 true
 */
export function autoReviewEnabledForThread(threadId: string): boolean {
  return threadId !== '';
}

/**
 * 从官方门面会话派生「当前回复」的待审对象：在审调用所在助手消息与其全部调用。
 * @param threadId 线程 id
 * @param callId 当前调用 id
 * @returns 回复对象或 undefined（调用不在会话历史：按跳过审查处理）
 */
function deriveGateResponse(threadId: string, callId: string): GateResponse | undefined {
  try {
    const facade = getDshAgentFacade(threadId, null);
    const history = facade.session.deriveMessages() as Array<{
      id?: string;
      role: string;
      content: ReadonlyArray<{ type?: string; id?: string; name?: string; arguments?: string }>;
    }>;
    // info 从最新向前定位持有该调用的助手消息（与官方 responseOf 语义一致）
    for (let i = history.length - 1; i >= 0; i--) {
      const message = history[i];
      if (message.role !== 'assistant') continue;
      const calls = message.content.filter(
        (block): block is { type: 'tool-call'; id: string; name: string; arguments: string } =>
          block.type === 'tool-call' && typeof block.id === 'string',
      );
      if (!calls.some((call) => call.id === callId)) continue;
      return {
        messageId: message.id ?? callId,
        calls: calls.map((call) => ({ id: call.id, name: call.name, arguments: call.arguments ?? '{}' })),
      };
    }
    return undefined;
  } catch (error) {
    aiLogger.warn(`[auto-review] derive response failed: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

/**
 * 单调用门入口（ideChatService 官方工具门调用）：内部派生整批回复后走批首判定。
 * @param input 线程 id、调用 id 与调用体、取消信号、事件推送（失败询问审批卡）
 * @returns 门结论（pass/reject/cancel）
 */
export async function runAutoReviewGateForCall(input: {
  threadId: string;
  callId: string;
  call: { name: string; arguments: string };
  signal: AbortSignal;
  /** 审批卡事件推送（宿主注入 pushIdeChatEvent 绑定 winId；缺省不询问） */
  pushEvent?: (payload: unknown) => void;
  /** 子任务 id（审批卡来源标识） */
  agentId?: string;
}): Promise<{ action: 'pass' } | { action: 'reject'; text: string; code: string } | { action: 'cancel' }> {
  const response = deriveGateResponse(input.threadId, input.callId);
  if (response === undefined) {
    // info 调用不在会话历史（异常通道）：跳过审查，交由既有交互门兜底
    return { action: 'pass' };
  }
  const { decideResponseAutoReview } = await import('./autoReviewWiring');
  const decision = await decideResponseAutoReview(input.threadId, response, input.signal, {
    ...(input.pushEvent !== undefined ? { pushEvent: input.pushEvent } : {}),
    ...(input.agentId !== undefined ? { agentId: input.agentId } : {}),
  });
  if (decision === undefined) {
    return { action: 'pass' };
  }
  if (decision.kind === 'run') {
    return { action: 'pass' };
  }
  if (decision.kind === 'cancel') {
    return { action: 'cancel' };
  }
  const position = Math.max(1, response.calls.findIndex((call) => call.id === input.callId) + 1);
  const rejection = decision.decide(input.callId, position);
  return { action: 'reject', text: rejection.text, code: rejection.code };
}

/** 决定缓存条目 */
interface ResponseDecisionEntry {
  /** 进行中的决定 promise（同批共享） */
  readonly decision: Promise<GateDecision | undefined>;
}

/** 每线程每回复的进行中决定缓存 */
const decisionsByThread = new Map<string, Map<string, ResponseDecisionEntry>>();

/** 决定缓存容量上限（线程数），超出清空防泄漏 */
const DECISION_CACHE_THREAD_LIMIT = 64;

/**
 * 取线程的决定缓存桶（缺失即建；超限清空）。
 * @param threadId 线程 id
 * @returns 该线程的回复决定映射
 */
function bucketOf(threadId: string): Map<string, ResponseDecisionEntry> {
  if (decisionsByThread.size >= DECISION_CACHE_THREAD_LIMIT) {
    decisionsByThread.clear();
  }
  let bucket = decisionsByThread.get(threadId);
  if (bucket === undefined) {
    bucket = new Map();
    decisionsByThread.set(threadId, bucket);
  }
  return bucket;
}

/** 门结果应用入参 */
export interface ApplyAutoReviewGateInput {
  /** 线程 id */
  readonly threadId: string;
  /** 当前调用 id */
  readonly callId: string;
  /** 当前调用（工具名 + 原始参数串） */
  readonly call: { name: string; arguments: string };
  /** 当前回复的助手消息 id */
  readonly responseMessageId: string;
  /** 本回复的全部调用（响应顺序；批首判定需要整批视图） */
  readonly responseCalls: readonly GateToolCall[];
  /** 取消信号 */
  readonly signal: AbortSignal;
  /** 审批策略为 never（无 UI 渠道场景）时无人可问 */
  readonly approvalNever?: boolean | undefined;
}

/**
 * 自动审批门入口：批首调用发起整批决定，全部调用等待并应用同一决定。
 * @param input 门应用入参
 * @returns pass 放行 / reject 携带模型可见拒绝文本 / cancel 取消
 */
export async function applyAutoReviewGate(
  input: ApplyAutoReviewGateInput,
): Promise<{ action: 'pass' } | { action: 'reject'; text: string; code: string } | { action: 'cancel' }> {
  const bucket = bucketOf(input.threadId);
  const key = input.responseMessageId;
  let entry = bucket.get(key);
  if (entry === undefined) {
    const response: GateResponse = { messageId: input.responseMessageId, calls: input.responseCalls };
    const decision = decideResponseAutoReview(input.threadId, response, input.signal).finally(() => {
      // info 回复决定结算后自清（同批调用已全部拿到引用，内存不随轮次增长）
      bucket.delete(key);
    });
    entry = { decision };
    bucket.set(key, entry);
  }
  let settled: GateDecision | undefined;
  try {
    settled = await entry.decision;
  } catch (error) {
    // info 决定管线内部已收口技术失败；此处仅防御取消传播
    if (input.signal.aborted) {
      return { action: 'cancel' };
    }
    aiLogger.warn(`[auto-review] gate decision error: ${error instanceof Error ? error.message : String(error)}`);
    return { action: 'pass' };
  }
  if (settled === undefined) {
    // info 服务缺失降级：跳过审查，走既有交互门
    return { action: 'pass' };
  }
  if (settled.kind === 'run') {
    return { action: 'pass' };
  }
  if (settled.kind === 'cancel') {
    return { action: 'cancel' };
  }
  const position = Math.max(1, input.responseCalls.findIndex((call) => call.id === input.callId) + 1);
  const rejection = settled.decide(input.callId, position);
  return { action: 'reject', text: rejection.text, code: rejection.code };
}

/**
 * 记录一次调用的结果码（工具结果落库时由宿主调用；连击计数数据源）。
 * @param threadId 线程 id
 * @param record 审查记录（含 user-decision 补写）
 */
export function recordAutoReviewResult(threadId: string, record: Parameters<typeof recordAutoReview>[1]): void {
  recordAutoReview(threadId, record);
}

/** 逐出线程决定缓存 */
export function evictGateDecisions(threadId: string): void {
  decisionsByThread.delete(threadId);
}

/** 清空全部决定缓存 */
export function clearGateDecisions(): void {
  decisionsByThread.clear();
}
