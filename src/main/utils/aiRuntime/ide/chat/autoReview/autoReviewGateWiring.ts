/**
 * IDE 工具门的自动审批挂接点：一次回复的批首调用发起整批审查决定，
 * 同批调用共享同一内存决定；拒绝时按调用 id 落到具体调用。
 * 决定缓存按线程 id + 助手消息 id 键控，turn 边界（step/end、turn/end 事件）
 * 清理。本模块是挂接层，供 ideChatService 官方工具门在交互门之前薄调用。
 */
import type { GateDecision, GateResponse } from './autoReviewGateCore';
import { decideResponseAutoReview } from './autoReviewWiring';
import { getDshAgentFacade } from '../../plugins/cordis/services/dshSessionCompat';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import { canonicalPolicyToolName } from '../agentApprovalCore';
import { StoreStorageKey } from '../../../../../consts';
import { aiLogger } from '../../../../logger';

/**
 * 读取自动审批开关（设置域 `agent.autoReviewEnabled`，缺省关闭）。
 * @returns 开关为 true 时启用
 */
function readAutoReviewEnabled(): boolean {
  try {
    const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    const agent = snapshot?.agent;
    if (agent && typeof agent === 'object' && !Array.isArray(agent)) {
      return (agent as Record<string, unknown>).autoReviewEnabled === true;
    }
    return false;
  } catch {
    // info 设置存储未就绪时按关闭处理（实验功能不默认生效）
    return false;
  }
}

/**
 * 自动审批是否对线程生效：rules 档 + 显式开启 `agent.autoReviewEnabled`（实验开关，默认关闭）。
 * @param threadId 线程 id
 * @returns 生效时为 true
 */
export function autoReviewEnabledForThread(threadId: string): boolean {
  return threadId !== '' && readAutoReviewEnabled();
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

/**
 * 取或发起一次回复的整批决定（批首调用发起，同批共享同一 promise）。
 * 决定结算后保留在缓存中：同批后续到达的调用（结算后才进入门）仍复用同一决定，
 * 避免同批重复审查。每线程保留最近若干回复决定，超出容量淘汰最旧条目。
 * @param threadId 线程 id
 * @param response 待审回复
 * @param signal 取消信号
 * @param options 审批询问选项（pushEvent/agentId）
 * @returns 决定 promise（undefined=服务缺失降级）
 */
function sharedDecisionOf(
  threadId: string,
  response: GateResponse,
  signal: AbortSignal,
  options: { readonly pushEvent?: ((payload: unknown) => void) | undefined; readonly agentId?: string | undefined },
): Promise<GateDecision | undefined> {
  const bucket = bucketOf(threadId);
  const key = response.messageId;
  const existing = bucket.get(key);
  if (existing !== undefined) {
    return existing.decision;
  }
  const decision = decideResponseAutoReview(threadId, response, signal, options);
  bucket.set(key, { decision });
  // info 容量上限：淘汰最旧回复决定（Map 插入序；保留当前条目）
  if (bucket.size > DECISIONS_PER_THREAD_LIMIT) {
    const oldest = bucket.keys().next().value;
    if (oldest !== undefined && oldest !== key) {
      bucket.delete(oldest);
    }
  }
  return decision;
}

/** 每线程保留的已结算回复决定上限 */
const DECISIONS_PER_THREAD_LIMIT = 64;

/**
 * 读取设置的命令权限档位（rules 档才启用自动审批替代审批卡）。
 * @returns 当前设置值为 rules 时返回 true
 */
function autoReviewModeIsRules(): boolean {
  try {
    const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    const agent = snapshot?.agent;
    if (agent && typeof agent === 'object' && !Array.isArray(agent)) {
      return (agent as Record<string, unknown>).shellPermissionMode === 'rules';
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * 从最近含工具调用的助手消息中，按规范工具名匹配等待审批的调用并构造待审回复。
 * @param threadId 线程 id
 * @param toolName 审批等待参数里的工具名（可能是 IDE 口径别名）
 * @returns 待审回复与匹配调用 id；匹配不到返回 undefined（回落既有审批卡）
 */
function deriveResponseForApproval(
  threadId: string,
  toolName: string,
): { response: GateResponse; matchedCallId: string } | undefined {
  try {
    const facade = getDshAgentFacade(threadId, null);
    const history = facade.session.deriveMessages() as Array<{
      id?: string;
      role: string;
      content: ReadonlyArray<{ type?: string; id?: string; name?: string; arguments?: string }>;
    }>;
    // info IDE 口径别名归一（bash↔run_command、write↔write_file 等）
    const wanted = canonicalPolicyToolName(toolName);
    for (let i = history.length - 1; i >= 0; i--) {
      const message = history[i];
      if (message.role !== 'assistant') continue;
      const calls = message.content.filter(
        (block): block is { type: 'tool-call'; id: string; name: string; arguments: string } =>
          block.type === 'tool-call' && typeof block.id === 'string',
      );
      if (calls.length === 0) continue;
      const matched = calls.find((call) => canonicalPolicyToolName(call.name) === wanted);
      if (matched === undefined) continue;
      return {
        matchedCallId: matched.id,
        response: {
          messageId: message.id ?? matched.id,
          calls: calls.map((call) => ({ id: call.id, name: call.name, arguments: call.arguments ?? '{}' })),
        },
      };
    }
    return undefined;
  } catch (error) {
    aiLogger.warn(`[auto-review] derive approval response failed: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

/**
 * 审批等待前的自动审批钩子：rules 档 + 自动审批开启时，需审批的调用先经审查模型
 * 批量裁决（审批卡之前的上游门）。匹配不到调用/未启用/服务缺失时返回 undefined，
 * 由调用方回落既有审批卡。
 * @param params 审批等待参数（含 emit/取消信号/工具名等）
 * @returns 决定结果（已处理）或 undefined（回落）
 */
export async function tryAutoReviewForApproval(params: {
  readonly threadId: string;
  readonly toolName: string;
  readonly signal: AbortSignal;
  readonly emit: (req: { approvalId: string; toolName: string; command?: string; path?: string; detail?: string }) => void;
  readonly agentId?: string;
}): Promise<{ approved: boolean; outcome: 'approved' | 'denied' | 'cancelled'; waitedMs: number } | undefined> {
  if (!autoReviewEnabledForThread(params.threadId) || !autoReviewModeIsRules()) {
    return undefined;
  }
  const derived = deriveResponseForApproval(params.threadId, params.toolName);
  if (derived === undefined) {
    return undefined;
  }
  const startedAt = Date.now();
  // info 审查失败时的兜底询问：经既有审批卡（emit 即审批请求下发通道）
  const pushEvent = (payload: unknown): void => {
    const record = payload as Record<string, unknown>;
    const { type: _type, threadId: _threadId, agentId: _agentId, ...request } = record;
    void _type;
    void _threadId;
    void _agentId;
    params.emit(request as { approvalId: string; toolName: string; command?: string; path?: string; detail?: string });
  };
  let settled: GateDecision | undefined;
  try {
    settled = await sharedDecisionOf(params.threadId, derived.response, params.signal, {
      pushEvent,
      ...(params.agentId !== undefined ? { agentId: params.agentId } : {}),
    });
  } catch (error) {
    if (params.signal.aborted) {
      return { approved: false, outcome: 'cancelled', waitedMs: Math.max(0, Date.now() - startedAt) };
    }
    aiLogger.warn(`[auto-review] approval gate error: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
  if (settled === undefined) {
    return undefined;
  }
  if (settled.kind === 'run') {
    return { approved: true, outcome: 'approved', waitedMs: Math.max(0, Date.now() - startedAt) };
  }
  if (settled.kind === 'cancel') {
    return { approved: false, outcome: 'cancelled', waitedMs: Math.max(0, Date.now() - startedAt) };
  }
  const position = Math.max(1, derived.response.calls.findIndex((call) => call.id === derived.matchedCallId) + 1);
  const rejection = settled.decide(derived.matchedCallId, position);
  aiLogger.info(`[auto-review] 审查拒绝调用: thread=${params.threadId} tool=${params.toolName} code=${rejection.code} reason=${rejection.reason}`);
  return { approved: false, outcome: 'denied', waitedMs: Math.max(0, Date.now() - startedAt) };
}

/**
 * 单调用门入口（ideChatService 官方工具门调用）：内部派生整批回复后走批首判定。
 * 同批调用按回复消息 id 共享同一决定——首个到达的调用发起审查，其余等待复用。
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
  let settled: GateDecision | undefined;
  try {
    settled = await sharedDecisionOf(input.threadId, response, input.signal, {
      ...(input.pushEvent !== undefined ? { pushEvent: input.pushEvent } : {}),
      ...(input.agentId !== undefined ? { agentId: input.agentId } : {}),
    });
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
  const position = Math.max(1, response.calls.findIndex((call) => call.id === input.callId) + 1);
  const rejection = settled.decide(input.callId, position);
  return { action: 'reject', text: rejection.text, code: rejection.code };
}

/** 逐出线程决定缓存 */
export function evictGateDecisions(threadId: string): void {
  decisionsByThread.delete(threadId);
}

/** 清空全部决定缓存 */
export function clearGateDecisions(): void {
  decisionsByThread.clear();
}
