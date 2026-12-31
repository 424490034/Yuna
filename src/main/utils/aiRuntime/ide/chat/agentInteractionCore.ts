/**
 * agentInteractionCore — IDE 内置 agent 交互门纯核心
 * 参考洋葱圈分层：纯逻辑 + 等待器注册表，不含任何 IO/IPC 依赖（Service 层组装，Rpc 层解析）
 * 四类门：工具审批（Bash/Write）/ 用户输入 / 计划提问 / 连续失败上限
 */

// info 门观察者事件类型（持久化联动数据源；类型来自续跑纯核）
import type { PendingGateEvent } from './gateResumeCore';
// info 会话范围审批记忆（approve-for-session 数据面：命中免审批 / 决策记录 / 会话结束失效）
import {
  buildApprovalMemoryKey,
  hasSessionApprovalKey,
  markApprovalKeyForSession,
} from '../../core/tools/approvalSessionMemory';
// info ask 表单语义（默认值/校验/备注）与主进程权威校验共用同一套纯逻辑
import {
  coerceFormData,
  coerceOptionNotes,
  defaultFormData,
  fieldError,
  stripAskFormMedia,
} from '../../../../../shared/ide/askForm/data';
import type {
  AskSubmission,
  HtmlForm,
} from '../../../../../shared/ide/askForm/types';

/** 工具审批请求载荷（与渲染层 ChatStreamPayload.tool_approval_request 一致） */
export type InteractionApprovalRequest = {
  approvalId: string;
  toolName: string;
  command?: string;
  path?: string;
  /** 可读动作摘要（能力工具等无命令/路径形态的工具在审批卡展示） */
  detail?: string;
};

/** 审批记录终态（通过/拒绝/取消/超时） */
export type ToolApprovalRecordOutcome = 'approved' | 'denied' | 'cancelled' | 'timeout';

/** 工具审批等待终态（含会话记忆命中路径） */
export type ToolApprovalWaitOutcome =
  | ToolApprovalRecordOutcome
  | 'session-memory';

/** 工具审批等待详细结果（通过判定、终态与等待耗时） */
export interface ToolApprovalWaitResult {
  /** 是否放行 */
  approved: boolean;
  /** 结算终态 */
  outcome: ToolApprovalWaitOutcome;
  /** 从发起等待到结算的耗时（毫秒，含排队时间） */
  waitedMs: number;
}

/** 审批等待参数 */
export interface WaitToolApprovalParams {
  /** 线程 id */
  threadId: string;
  /** 取消信号 */
  signal: AbortSignal;
  /** 审批请求下发回调 */
  emit: (req: InteractionApprovalRequest) => void;
  /** 工具名 */
  toolName: string;
  /** 命令文本（展示与记忆键） */
  command?: string;
  /** 文件路径（展示与记忆键） */
  path?: string;
  /** 可读动作摘要（能力工具等无命令/路径形态的工具在审批卡展示） */
  detail?: string;
  /** 调用入参（approve-for-session 参数模式记忆键；对象/数组按稳定序列化摘要） */
  args?: Record<string, unknown>;
  /** 子任务审批标识（存在时渲染层审批卡标注「来自子任务」，跨线程恢复时透传） */
  agentId?: string;
  /** 决策超时窗口（毫秒；>0 启用，超时按中止默认拒绝结算） */
  decisionTimeoutMs?: number;
  /** 跳过自动审批审查（审查失败兜底询问等内部二次审批使用，防递归） */
  skipAutoReview?: boolean;
}

/** 审批记录事件（供持久化观察者消费；不含 IO） */
export type ToolApprovalRecordEvent =
	| {
			phase: 'requested';
			threadId: string;
			approvalId: string;
			toolName: string;
			command?: string;
			path?: string;
			detail?: string;
			agentId?: string;
			at: number;
	  }
	| {
			phase: 'resolved';
			threadId: string;
			approvalId: string;
			toolName: string;
			approved: boolean;
			outcome: ToolApprovalRecordOutcome;
			reason?: string;
			at: number;
	  };

/** 审批记录观察者 */
export type ToolApprovalRecordObserver = (event: ToolApprovalRecordEvent) => void;

/** 单题选项（userQuestions 结构透传） */
export interface InteractionUserInputOption {
  /** 选项标签 */
  label: string;
  /** 选项说明 */
  description?: string;
}

/** 单题展示意图（透传官方 userQuestions 意图） */
export type InteractionUserInputIntent =
  | {
      /** 计划评审意图 */
      kind: 'plan-review';
      /** 通过选项标签 */
      approve: string;
      /** 被评审计划对应的工具调用 id */
      callId?: string;
    }
  | {
      /** 审批决策意图（固定动作、无自由文本） */
      kind: 'approval';
      /** 允许选项标签 */
      approve: string;
      /** 拒绝选项标签 */
      reject: string;
      /** 可记住的长期选项对 */
      remember?: { approve: string; reject: string };
      /** 主体元数据 */
      subject?: { name: string; icon?: string };
      /** 本地化问题与范围文案 */
      display?: {
        /** 问题与范围正文 */
        question: { en: string; [locale: string]: string };
        /** 补充范围说明 */
        detail?: { en: string; [locale: string]: string };
        /** 允许按钮文案 */
        approve?: { en: string; [locale: string]: string };
      };
    };

/** 单题结构（渲染层按官方 PendingQuestion 语义消费） */
export interface InteractionUserInputQuestion {
  /** 问题 id（答案解析时回显） */
  id: string;
  /** 问题正文 */
  question: string;
  /** 补充详情 */
  detail?: string;
  /** 分组标题 */
  header?: string;
  /** 选项列表 */
  options?: InteractionUserInputOption[];
  /** 是否多选 */
  multiSelect?: boolean;
  /** 展示意图 */
  intent?: InteractionUserInputIntent;
}

/** ask 请求（与渲染层 AgentUserInputRequest 一致；form 由主进程解析后下发） */
export type InteractionUserInputRequest = {
  requestId: string;
  agentId: string;
  agentTitle: string;
  /** 模型原始 HTML */
  html: string;
  /** 解析后的表单模型 */
  form: HtmlForm;
  createdAt: number;
  /** 结构化提问列表（cordis userQuestions 来源时携带，供官方提问/审批卡消费） */
  questions?: InteractionUserInputQuestion[];
};

/** 计划提问载荷（与渲染层 ChatStreamPayload.plan_question_request 一致） */
export type InteractionPlanQuestion = {
  requestId: string;
  question: {
    text: string;
    options: { id: string; label: string }[];
    freeform?: boolean;
  };
};

/** 错误上限决策 */
export type MistakeLimitDecision =
  | { action: 'continue' }
  | { action: 'stop'; message?: string }
  | { action: 'hint'; userText: string };

/** 首包预警决策（渲染层弹窗二选一：继续等待 / 立即终止） */
export type FirstChunkGateDecision = { action: 'continue' } | { action: 'stop' };

/** 工具审批等待器（等待器结算时回传通过与终态） */
type ApprovalWaiter = (
  approved: boolean,
  outcome: Exclude<ToolApprovalWaitOutcome, 'timeout' | 'session-memory'>,
) => void;
/** ask 等待器（表单数据；超时/取消标记可选） */
type UserInputWaiter = (payload: AskSubmission) => void;
/** 计划提问等待器 */
type PlanQuestionWaiter = (payload: {
  answerText: string;
  skipped?: boolean;
}) => void;
/** 错误上限等待器 */
type MistakeLimitWaiter = (decision: MistakeLimitDecision) => void;
/** 首包预警决策等待器 */
type FirstChunkGateWaiter = (decision: FirstChunkGateDecision) => void;

/** 工具审批等待条目（载荷供跨线程/窗口重载恢复审批卡） */
interface ApprovalEntry {
  fn: ApprovalWaiter;
  threadId: string;
  createdAt: number;
  request: InteractionApprovalRequest;
  agentId?: string;
  /** 会话记忆键（approve-for-session 记录用；空串=无键不记录） */
  sessionKey?: string;
}
/** 用户输入等待条目 */
interface UserInputEntry {
  fn: UserInputWaiter;
  threadId: string;
  createdAt: number;
  request: InteractionUserInputRequest;
}
/** 计划提问等待条目 */
interface PlanQuestionEntry {
  fn: PlanQuestionWaiter;
  threadId: string;
  createdAt: number;
  request: InteractionPlanQuestion;
}
/** 错误上限等待条目 */
interface MistakeLimitEntry {
  fn: MistakeLimitWaiter;
  threadId: string;
  createdAt: number;
  payload: {
    recoveryId: string;
    consecutiveFailures: number;
    threshold: number;
  };
}
/** 首包预警决策等待条目 */
interface FirstChunkGateEntry {
  fn: FirstChunkGateWaiter;
  threadId: string;
  createdAt: number;
  payload: {
    gateId: string;
    warnMs: number;
    terminateMs: number;
  };
}

/** 等待器注册表（模块级单例，chatRpc respond 通道经 resolve 系列函数解锁） */
const approvalWaiters = new Map<string, ApprovalEntry>();
const userInputWaiters = new Map<string, UserInputEntry>();
const planQuestionWaiters = new Map<string, PlanQuestionEntry>();
const mistakeLimitWaiters = new Map<string, MistakeLimitEntry>();
const firstChunkGateWaiters = new Map<string, FirstChunkGateEntry>();

/** 线程级门观察者注册表（并发轮各注册各的，互不覆盖） */
const gateObservers = new Map<string, (evt: PendingGateEvent) => void>();

/** 挂起门开合的进程级变化监听器（供协作等旁路订阅，不干扰线程级观察者） */
const pendingInteractionListeners = new Set<(threadId: string) => void>();

/** 审批记录观察者（进程级单例；缺失时不记录，不影响审批主链） */
let toolApprovalRecordObserver: ToolApprovalRecordObserver | null = null;

/** 注册/注销审批记录观察者（cb 为 null 时注销） */
export function setToolApprovalRecordObserver(
	cb: ToolApprovalRecordObserver | null,
): void {
	toolApprovalRecordObserver = cb;
}

/** 发射审批记录事件（观察者异常不影响审批决策） */
function notifyToolApprovalRecord(event: ToolApprovalRecordEvent): void {
	try {
		toolApprovalRecordObserver?.(event);
	} catch {
		// info 记录观察者异常不得改变审批结果
	}
}

/** 发射审批结算事件 */
function notifyToolApprovalResolved(input: {
	threadId: string;
	approvalId: string;
	toolName: string;
	approved: boolean;
	outcome: ToolApprovalRecordOutcome;
	reason?: string;
}): void {
	notifyToolApprovalRecord({
		phase: 'resolved',
		threadId: input.threadId,
		approvalId: input.approvalId,
		toolName: input.toolName,
		approved: input.approved,
		outcome: input.outcome,
		...(input.reason !== undefined ? { reason: input.reason } : {}),
		at: Date.now(),
	});
}

/** 注册/注销指定线程的门观察者（cb 为 null 时注销） */
export function setPendingGateObserverForThread(
  threadId: string,
  cb: ((evt: PendingGateEvent) => void) | null,
): void {
  if (cb) {
    gateObservers.set(threadId, cb);
  } else {
    gateObservers.delete(threadId);
  }
}

/** 向指定线程观察者发射门事件（未注册时静默） */
function notifyGate(evt: PendingGateEvent): void {
  gateObservers.get(evt.threadId)?.(evt);
  notifyPendingInteractionChange(evt.threadId);
}

/** 通知挂起门开合（旁路监听器异常隔离，不影响交互主链） */
function notifyPendingInteractionChange(threadId: string): void {
  for (const listener of pendingInteractionListeners) {
    try {
      listener(threadId);
    } catch {
      // info 旁路监听异常不得改变交互门结果
    }
  }
}

/**
 * 订阅挂起门开合变化（供协作等旁路按线程过滤）。
 * @param listener 变化回调（参数为线程 id）
 * @returns 取消订阅函数
 */
export function onPendingInteractionChange(listener: (threadId: string) => void): () => void {
  pendingInteractionListeners.add(listener);
  return () => {
    pendingInteractionListeners.delete(listener);
  };
}

/** 挂起交互门快照（渲染层跨线程切换/窗口重载恢复审批卡的数据源） */
export type PendingInteractionSnapshot =
  | {
      kind: 'tool_approval';
      id: string;
      threadId: string;
      createdAt: number;
      request: InteractionApprovalRequest;
      agentId?: string;
    }
  | {
      kind: 'user_input';
      id: string;
      threadId: string;
      createdAt: number;
      request: InteractionUserInputRequest;
    }
  | {
      kind: 'plan_question';
      id: string;
      threadId: string;
      createdAt: number;
      request: InteractionPlanQuestion;
    }
  | {
      kind: 'mistake_limit';
      id: string;
      threadId: string;
      createdAt: number;
      request: {
        recoveryId: string;
        consecutiveFailures: number;
        threshold: number;
      };
    }
  | {
      kind: 'first_chunk_gate';
      id: string;
      threadId: string;
      createdAt: number;
      request: {
        gateId: string;
        warnMs: number;
        terminateMs: number;
      };
    };

/** 枚举指定线程的全部挂起交互门（按创建时间升序；resolve/中止后自动移除） */
export function listPendingInteractionsForThread(
  threadId: string,
): PendingInteractionSnapshot[] {
  const out: PendingInteractionSnapshot[] = [];
  for (const [id, e] of approvalWaiters) {
    if (e.threadId === threadId) {
      out.push({
        kind: 'tool_approval',
        id,
        threadId,
        createdAt: e.createdAt,
        request: e.request,
        ...(e.agentId ? { agentId: e.agentId } : {}),
      });
    }
  }
  for (const [id, e] of userInputWaiters) {
    if (e.threadId === threadId) {
      out.push({
        kind: 'user_input',
        id,
        threadId,
        createdAt: e.createdAt,
        request: e.request,
      });
    }
  }
  for (const [id, e] of planQuestionWaiters) {
    if (e.threadId === threadId) {
      out.push({
        kind: 'plan_question',
        id,
        threadId,
        createdAt: e.createdAt,
        request: e.request,
      });
    }
  }
  for (const [id, e] of mistakeLimitWaiters) {
    if (e.threadId === threadId) {
      out.push({
        kind: 'mistake_limit',
        id,
        threadId,
        createdAt: e.createdAt,
        request: e.payload,
      });
    }
  }
  for (const [id, e] of firstChunkGateWaiters) {
    if (e.threadId === threadId) {
      out.push({
        kind: 'first_chunk_gate',
        id,
        threadId,
        createdAt: e.createdAt,
        request: e.payload,
      });
    }
  }
  return out.sort((a, b) => a.createdAt - b.createdAt);
}

/** 生成线程前缀 key（多线程隔离） */
const key = (threadId: string, tag: string, seq: number): string =>
  `${tag}:${threadId}:${Date.now()}:${seq}`;

/**
 * 门决策超时助手：装载超时计时器并返回结算守卫。
 * 超时触发时执行 onTimeout；守卫首次调用（正常结算/中止）后幂等并清理计时器，
 * 保证 resolve/abort/timeout 三路互斥，防双结算与晚到回调副作用
 */
function armDecisionTimeout(
  timeoutMs: number,
  onTimeout: () => void,
): (release: () => void) => void {
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timer = null;
      // 超时路径共享 settled 状态：先于守卫结算则后续 resolve/abort 幂等
      if (settled) {
        return;
      }
      settled = true;
      onTimeout();
    }, timeoutMs);
  }
  // 结算守卫：首次调用执行 release 并清理计时器（未启用超时时恒放行首调）
  return (release: () => void): void => {
    if (settled) {
      return;
    }
    settled = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    release();
  };
}

/**
 * 取消指定线程的待审计划提问（计划暂停/离开计划模式时调用）：
 * 待审卡关闭，模型侧按跳过结算，避免暂停后仍可被拾起作答。
 * @param threadId 线程 id
 */
export function cancelPlanQuestionsForThread(threadId: string): void {
  for (const [id, entry] of [...planQuestionWaiters]) {
    if (entry.threadId !== threadId) {
      continue;
    }
    planQuestionWaiters.delete(id);
    notifyGate({ action: 'remove', kind: 'plan_question', id, threadId });
    entry.fn({ answerText: '', skipped: true });
  }
}

/** 中止指定线程的全部等待器（轮次中止/线程删除时调用，防止 Promise 泄漏） */
export function abortInteractionWaitersForThread(threadId: string): void {
  // info 先清排队队列：防活门 fn(false) 完成时 promoteNext 提升新门导致中止后残留活卡
  denyQueuedApprovals(threadId);
  for (const [id, entry] of [...approvalWaiters]) {
    if (entry.threadId === threadId) {
      approvalWaiters.delete(id);
      notifyGate({ action: 'remove', kind: 'tool_approval', id, threadId });
      notifyToolApprovalResolved({
        threadId: entry.threadId,
        approvalId: id,
        toolName: entry.request.toolName,
        approved: false,
        outcome: 'cancelled',
        reason: '交互门已中止',
      });
      entry.fn(false, 'cancelled');
    }
  }
  for (const [id, entry] of [...userInputWaiters]) {
    if (entry.threadId === threadId) {
      userInputWaiters.delete(id);
      notifyGate({ action: 'remove', kind: 'user_input', id, threadId });
      entry.fn({ data: {}, aborted: true });
    }
  }
  for (const [id, entry] of [...planQuestionWaiters]) {
    if (entry.threadId === threadId) {
      planQuestionWaiters.delete(id);
      notifyGate({ action: 'remove', kind: 'plan_question', id, threadId });
      entry.fn({ answerText: '', skipped: true });
    }
  }
  for (const [id, entry] of [...mistakeLimitWaiters]) {
    if (entry.threadId === threadId) {
      mistakeLimitWaiters.delete(id);
      notifyGate({ action: 'remove', kind: 'mistake_limit', id, threadId });
      entry.fn({ action: 'stop', message: '已中止生成。' });
    }
  }
  for (const [id, entry] of [...firstChunkGateWaiters]) {
    if (entry.threadId === threadId) {
      firstChunkGateWaiters.delete(id);
      notifyGate({ action: 'remove', kind: 'first_chunk_gate', id, threadId });
      entry.fn({ action: 'stop' });
    }
  }
}

// ── 工具审批门 ──

/** 线程级审批串行化：每线程同时至多一个活门，活门 id 标记 */
const activeApprovalIdByThread = new Map<string, string>();

/** 排队审批条目：提升时 activate（emit+注册等待器+快照登记），中止时 deny（直接拒绝） */
interface QueuedApproval {
  id: string;
  settled: boolean;
  activate: () => void;
  deny: () => void;
}

/** 线程级审批排队队列（活门存在时新到审批入队，不 emit 不进快照） */
const approvalQueuesByThread = new Map<string, QueuedApproval[]>();

/** 拒绝并清空线程排队队列（轮次中止/线程删除时调用；逐条标记 settled 防 promote 复活） */
function denyQueuedApprovals(threadId: string): void {
  const queue = approvalQueuesByThread.get(threadId);
  if (!queue) {
    return;
  }
  for (const item of queue.splice(0)) {
    item.settled = true;
    item.deny();
  }
  approvalQueuesByThread.delete(threadId);
}

/** 活门完成后提升队头为活门（跳过已中止条目；队列耗尽时清空活门标记） */
function promoteNextApproval(threadId: string): void {
  const queue = approvalQueuesByThread.get(threadId);
  if (!queue) {
    return;
  }
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (next.settled) {
      continue;
    }
    activeApprovalIdByThread.set(threadId, next.id);
    next.activate();
    return;
  }
  approvalQueuesByThread.delete(threadId);
  activeApprovalIdByThread.delete(threadId);
}

/** 发起工具审批等待（返回 Promise<boolean> 兼容包装） */
export async function waitToolApproval(params: WaitToolApprovalParams): Promise<boolean> {
  const result = await waitToolApprovalDetailed(params);
  return result.approved;
}

/** 发起工具审批等待（详细结果：通过判定、终态与等待耗时） */
export async function waitToolApprovalDetailed(
  params: WaitToolApprovalParams,
): Promise<ToolApprovalWaitResult> {
  // info 自动审批：规则内放行档且开启自动审批时，确定需审批的调用先由审查模型批量裁决；
  // info 审查通过/拒绝直接返回结果，未启用或无法匹配（如钩子授权）回落既有审批卡。
  if (!params.skipAutoReview) {
    try {
      const { tryAutoReviewForApproval } = await import('./autoReview/autoReviewGateWiring');
      const decided = await tryAutoReviewForApproval(params);
      if (decided !== undefined) {
        return decided;
      }
    } catch {
      // info 自动审批异常不阻断既有审批卡路径
    }
  }
  return waitToolApprovalCore(params);
}

/** 既有审批等待实现（经自动审批预检后进入） */
function waitToolApprovalCore(
  params: WaitToolApprovalParams,
): Promise<ToolApprovalWaitResult> {
  const id = key(params.threadId, 'ta', waitToolApprovalSeq++);
  const startedAt = Date.now();
  return new Promise<ToolApprovalWaitResult>((resolve) => {
    const finish = (approved: boolean, outcome: ToolApprovalWaitOutcome): void => {
      resolve({ approved, outcome, waitedMs: Math.max(0, Date.now() - startedAt) });
    };
    if (params.signal.aborted) {
      finish(false, 'cancelled');
      return;
    }
    // info 会话记忆键（工具+参数模式）：命中与记录的统一键（命令/路径并入模式）
    const sessionKey = buildApprovalMemoryKey(params.toolName, {
      ...(params.command !== undefined ? { command: params.command } : {}),
      ...(params.path !== undefined ? { path: params.path } : {}),
      ...(params.args ?? {}),
    });
    // info 会话记忆命中：本会话内同类操作已获批（approve-for-session）→ 免审批直接放行
    // info 不 emit 不进快照（无审批卡），与「命中后免审批」语义一致
    if (hasSessionApprovalKey(params.threadId, sessionKey)) {
      finish(true, 'session-memory');
      return;
    }
    // info 已中止轮次不再下发审批载荷（先查 aborted 再 emit），防悬空审批卡
    const request: InteractionApprovalRequest = {
      approvalId: id,
      toolName: params.toolName,
      ...(params.command ? { command: params.command } : {}),
      ...(params.path ? { path: params.path } : {}),
      ...(params.detail ? { detail: params.detail } : {}),
    };
    // info 提升为活门：emit 审批请求 + 注册等待器 + 快照登记
    const activate = () => {
      activeApprovalIdByThread.set(params.threadId, id);
      // info 记录先于审批卡下发：会话文件可在提示打开前感知挂起审批
      notifyToolApprovalRecord({
        phase: 'requested',
        threadId: params.threadId,
        approvalId: id,
        toolName: request.toolName,
        ...(request.command !== undefined ? { command: request.command } : {}),
        ...(request.path !== undefined ? { path: request.path } : {}),
        ...(request.detail !== undefined ? { detail: request.detail } : {}),
        ...(params.agentId ? { agentId: params.agentId } : {}),
        at: Date.now(),
      });
      params.emit(request);
      // info 决策超时守卫：超时按中止默认（拒绝）结算并提升队头，防审批卡挂死整轮
      const settle = armDecisionTimeout(params.decisionTimeoutMs ?? 0, () => {
        params.signal.removeEventListener('abort', onAbort);
        approvalWaiters.delete(id);
        if (activeApprovalIdByThread.get(params.threadId) === id) {
          activeApprovalIdByThread.delete(params.threadId);
        }
        notifyGate({
          action: 'remove',
          kind: 'tool_approval',
          id,
          threadId: params.threadId,
        });
        notifyToolApprovalResolved({
          threadId: params.threadId,
          approvalId: id,
          toolName: request.toolName,
          approved: false,
          outcome: 'timeout',
          reason: '等待用户决策超时，已自动拒绝',
        });
        finish(false, 'timeout');
        promoteNextApproval(params.threadId);
      });
      const onAbort = () => {
        approvalWaiters.delete(id);
        if (activeApprovalIdByThread.get(params.threadId) === id) {
          activeApprovalIdByThread.delete(params.threadId);
        }
        notifyGate({
          action: 'remove',
          kind: 'tool_approval',
          id,
          threadId: params.threadId,
        });
        // info 轮次中止语义：活门拒绝且全部排队门一并拒绝（全清），不再提升
        notifyToolApprovalResolved({
          threadId: params.threadId,
          approvalId: id,
          toolName: request.toolName,
          approved: false,
          outcome: 'cancelled',
          reason: '轮次已取消',
        });
        denyQueuedApprovals(params.threadId);
        settle(() => {
          finish(false, 'cancelled');
        });
      };
      params.signal.addEventListener('abort', onAbort, { once: true });
      approvalWaiters.set(id, {
        fn: (approved, outcome) => {
          params.signal.removeEventListener('abort', onAbort);
          approvalWaiters.delete(id);
          if (activeApprovalIdByThread.get(params.threadId) === id) {
            activeApprovalIdByThread.delete(params.threadId);
          }
          // info 活门完成后提升队头：串行下 UI 依次展示下一张审批卡
          settle(() => {
            finish(approved, outcome);
            promoteNextApproval(params.threadId);
          });
        },
        threadId: params.threadId,
        createdAt: Date.now(),
        request,
        ...(params.agentId ? { agentId: params.agentId } : {}),
        ...(sessionKey ? { sessionKey } : {}),
      });
      // info 挂起成功通知观察者（持久化联动数据源）
      notifyGate({
        action: 'add',
        kind: 'tool_approval',
        id,
        threadId: params.threadId,
        createdAt: Date.now(),
        request,
        ...(params.agentId ? { agentId: params.agentId } : {}),
      });
    };

    // info 串行化：已有活门且等待器在册时排队（不 emit/不进快照），活门完成时按序提升；
    // info 标记存在但等待器缺失属异常残留，直接自愈为活门防死锁
    const activeId = activeApprovalIdByThread.get(params.threadId);
    if (activeId && approvalWaiters.has(activeId)) {
      const entry: QueuedApproval = {
        id,
        settled: false,
        activate,
        deny: () => {
          finish(false, 'cancelled');
        },
      };
      const queue = approvalQueuesByThread.get(params.threadId) ?? [];
      queue.push(entry);
      approvalQueuesByThread.set(params.threadId, queue);
      // info 排队期间轮次中止：脱离队列并按拒绝解锁（与活门 onAbort 的全清语义汇合，幂等）
      const onAbortQueued = () => {
        if (entry.settled) {
          return;
        }
        entry.settled = true;
        const queueNow = approvalQueuesByThread.get(params.threadId);
        const idx = queueNow ? queueNow.indexOf(entry) : -1;
        if (queueNow && idx >= 0) {
          queueNow.splice(idx, 1);
        }
        finish(false, 'cancelled');
      };
      params.signal.addEventListener('abort', onAbortQueued, { once: true });
      return;
    }
    activate();
  });
}
let waitToolApprovalSeq = 0;

/**
 * 按子任务 agentId 拒绝解锁其全部挂起审批（终态 abort 链路：
 * closeManagedAgent → signal abort → gate 清理；子任务终态时调用防审批等待器泄漏）
 * @param agentId 子任务 id
 * @returns 实际解锁的等待器数量
 */
export function resolveApprovalWaitersForAgent(agentId: string): number {
  let released = 0;
  for (const [id, entry] of [...approvalWaiters]) {
    if (entry.agentId === agentId && resolveToolApproval(id, false)) {
      released += 1;
    }
  }
  return released;
}

/** 由 RPC 通道解析工具审批（无对应等待器时返回 false） */
// info scope=session 时记录会话记忆键（approve-for-session：同会话同类操作后续免审批）
export function resolveToolApproval(
  approvalId: string,
  approved: boolean,
  scope?: 'session',
): boolean {
  const entry = approvalWaiters.get(approvalId);
  if (!entry) {
    return false;
  }
  if (approved && scope === 'session' && entry.sessionKey) {
    markApprovalKeyForSession(entry.threadId, entry.sessionKey);
  }
  approvalWaiters.delete(approvalId);
  notifyGate({
    action: 'remove',
    kind: 'tool_approval',
    id: approvalId,
    threadId: entry.threadId,
  });
  notifyToolApprovalResolved({
    threadId: entry.threadId,
    approvalId,
    toolName: entry.request.toolName,
    approved,
    outcome: approved ? 'approved' : 'denied',
  });
  entry.fn(approved, approved ? 'approved' : 'denied');
  return true;
}

// ── ask 表单门 ──

/**
 * 发起 ask 等待（工具 execute 内调用，阻塞到用户提交/取消/超时）
 */
export function waitUserInput(params: {
  threadId: string;
  signal: AbortSignal;
  emit: (req: InteractionUserInputRequest) => void;
  html: string;
  form: HtmlForm;
  agentId?: string;
  agentTitle?: string;
  /** 结构化提问列表（cordis userQuestions 来源时透传） */
  questions?: InteractionUserInputQuestion[];
  /** 决策超时窗口（毫秒；>0 启用，超时按表单当前默认值提交） */
  decisionTimeoutMs?: number;
}): Promise<AskSubmission> {
  const requestId = key(params.threadId, 'ui', waitUserInputSeq++);
  const request: InteractionUserInputRequest = {
    requestId,
    agentId: params.agentId ?? 'ide-agent',
    agentTitle: params.agentTitle ?? 'IDE Agent',
    html: params.html,
    form: params.form,
    createdAt: Date.now(),
    ...(params.questions ? { questions: params.questions } : {}),
  };
  // info 持久化/跨窗口快照去掉内联图片数据，避免 base64 撑大 gate 记录
  const snapshotRequest: InteractionUserInputRequest = {
    ...request,
    form: stripAskFormMedia(params.form),
  };
  return new Promise<AskSubmission>((resolve) => {
    if (params.signal.aborted) {
      resolve({ data: {}, aborted: true });
      return;
    }
    // info 已中止轮次不再下发输入载荷（先查 aborted 再 emit），防悬空提问卡
    params.emit(request);
    // 决策超时守卫：超时按预选值/预填值提交，避免提问卡挂死整轮
    const settle = armDecisionTimeout(params.decisionTimeoutMs ?? 0, () => {
      params.signal.removeEventListener('abort', onAbort);
      userInputWaiters.delete(requestId);
      notifyGate({
        action: 'remove',
        kind: 'user_input',
        id: requestId,
        threadId: params.threadId,
      });
      resolve({ data: defaultFormData(params.form), timedOut: true });
    });
    const onAbort = () => {
      userInputWaiters.delete(requestId);
      notifyGate({
        action: 'remove',
        kind: 'user_input',
        id: requestId,
        threadId: params.threadId,
      });
      settle(() => resolve({ data: {}, aborted: true }));
    };
    params.signal.addEventListener('abort', onAbort, { once: true });
    userInputWaiters.set(requestId, {
      fn: (payload) => {
        params.signal.removeEventListener('abort', onAbort);
        userInputWaiters.delete(requestId);
        settle(() => resolve(payload));
      },
      threadId: params.threadId,
      createdAt: Date.now(),
      request: snapshotRequest,
    });
    // info 挂起成功通知观察者（持久化联动数据源）
    notifyGate({
      action: 'add',
      kind: 'user_input',
      id: requestId,
      threadId: params.threadId,
      createdAt: Date.now(),
      request: snapshotRequest,
    });
  });
}
let waitUserInputSeq = 0;

/** 提问提交解析结果：已结算 / 未命中等待器 / 表单校验未通过 */
export type ResolveUserInputOutcome = 'resolved' | 'not-pending' | 'invalid';

/**
 * 由 RPC 通道解析 ask 提交。
 * 主进程按解析后的表单做权威校验：校验未通过（invalid）保留等待器交由前端修正后重提；
 * 未命中等待器（not-pending）交由上层决定是否走恢复态门续跑。
 */
export function resolveUserInput(
  requestId: string,
  payload: {
    /** 表单数据 */
    data?: unknown;
    /** 选项备注 */
    optionNotes?: unknown;
    /** 是否超时提交 */
    timedOut?: unknown;
    /** 是否由用户取消 */
    aborted?: unknown;
  },
): ResolveUserInputOutcome {
  const entry = userInputWaiters.get(requestId);
  if (!entry) {
    return 'not-pending';
  }
  if (payload.aborted === true) {
    userInputWaiters.delete(requestId);
    notifyGate({
      action: 'remove',
      kind: 'user_input',
      id: requestId,
      threadId: entry.threadId,
    });
    entry.fn({ data: {}, aborted: true });
    return 'resolved';
  }
  const data = coerceFormData(payload.data);
  for (const field of entry.request.form.fields) {
    if (!field.name) {
      continue;
    }
    if (fieldError(field, data[field.name])) {
      return 'invalid';
    }
  }
  const notes = coerceOptionNotes(payload.optionNotes);
  userInputWaiters.delete(requestId);
  notifyGate({
    action: 'remove',
    kind: 'user_input',
    id: requestId,
    threadId: entry.threadId,
  });
  entry.fn({
    data,
    ...(notes.length > 0 ? { optionNotes: notes } : {}),
    ...(payload.timedOut === true ? { timedOut: true } : {}),
  });
  return 'resolved';
}

// ── 计划提问门 ──

/**
 * 发起计划提问等待（计划模式下向用户提问，阻塞到回复/跳过）
 * @returns answerText 用户回复文本；skipped 为 true 时表示用户跳过
 */
export function waitPlanQuestion(params: {
  threadId: string;
  signal: AbortSignal;
  emit: (q: InteractionPlanQuestion) => void;
  question: InteractionPlanQuestion['question'];
  /** 决策超时窗口（毫秒；>0 启用，超时按跳过默认结算） */
  decisionTimeoutMs?: number;
}): Promise<{ answerText: string; skipped: boolean }> {
  const requestId = key(params.threadId, 'pq', waitPlanQuestionSeq++);
  const payload: InteractionPlanQuestion = {
    requestId,
    question: params.question,
  };
  return new Promise((resolve) => {
    if (params.signal.aborted) {
      resolve({ answerText: '', skipped: true });
      return;
    }
    // info 已中止轮次不再下发提问载荷（先查 aborted 再 emit），防悬空提问卡
    params.emit(payload);
    // 决策超时守卫：超时按跳过默认结算，防提问卡挂死整轮
    const settle = armDecisionTimeout(params.decisionTimeoutMs ?? 0, () => {
      params.signal.removeEventListener('abort', onAbort);
      planQuestionWaiters.delete(requestId);
      notifyGate({
        action: 'remove',
        kind: 'plan_question',
        id: requestId,
        threadId: params.threadId,
      });
      resolve({ answerText: '', skipped: true });
    });
    const onAbort = () => {
      planQuestionWaiters.delete(requestId);
      notifyGate({
        action: 'remove',
        kind: 'plan_question',
        id: requestId,
        threadId: params.threadId,
      });
      settle(() => resolve({ answerText: '', skipped: true }));
    };
    params.signal.addEventListener('abort', onAbort, { once: true });
    planQuestionWaiters.set(requestId, {
      fn: (p) => {
        params.signal.removeEventListener('abort', onAbort);
        planQuestionWaiters.delete(requestId);
        settle(() =>
          resolve({ answerText: p.answerText, skipped: p.skipped === true }),
        );
      },
      threadId: params.threadId,
      createdAt: Date.now(),
      request: payload,
    });
    // info 挂起成功通知观察者（持久化联动数据源）
    notifyGate({
      action: 'add',
      kind: 'plan_question',
      id: requestId,
      threadId: params.threadId,
      createdAt: Date.now(),
      request: payload,
    });
  });
}
let waitPlanQuestionSeq = 0;

/** 由 RPC 通道解析计划提问（无对应等待器时返回 false） */
export function resolvePlanQuestion(
  requestId: string,
  answerText: string,
  skipped?: boolean,
): boolean {
  const entry = planQuestionWaiters.get(requestId);
  if (!entry) {
    return false;
  }
  planQuestionWaiters.delete(requestId);
  notifyGate({
    action: 'remove',
    kind: 'plan_question',
    id: requestId,
    threadId: entry.threadId,
  });
  entry.fn({ answerText, skipped });
  return true;
}

// ── 连续失败上限门 ──

/**
 * 发起错误上限恢复等待（达到阈值时暂停，用户可选继续/停止/补充说明）
 */
export function waitMistakeLimit(params: {
  threadId: string;
  signal: AbortSignal;
  emit: (payload: {
    recoveryId: string;
    consecutiveFailures: number;
    threshold: number;
  }) => void;
  consecutiveFailures: number;
  threshold: number;
  /** 决策超时窗口（毫秒；>0 启用，超时按停止默认结算） */
  decisionTimeoutMs?: number;
}): Promise<MistakeLimitDecision> {
  const recoveryId = key(params.threadId, 'ml', waitMistakeLimitSeq++);
  return new Promise((resolve) => {
    if (params.signal.aborted) {
      resolve({ action: 'stop', message: '已中止生成。' });
      return;
    }
    // info 已中止轮次不再下发恢复载荷（先查 aborted 再 emit），防悬空恢复卡
    params.emit({
      recoveryId,
      consecutiveFailures: params.consecutiveFailures,
      threshold: params.threshold,
    });
    // 决策超时守卫：超时按停止默认结算（区别于中止文案），防恢复卡挂死整轮
    const settle = armDecisionTimeout(params.decisionTimeoutMs ?? 0, () => {
      params.signal.removeEventListener('abort', onAbort);
      mistakeLimitWaiters.delete(recoveryId);
      notifyGate({
        action: 'remove',
        kind: 'mistake_limit',
        id: recoveryId,
        threadId: params.threadId,
      });
      resolve({ action: 'stop', message: '等待用户决策超时，已自动停止本轮。' });
    });
    const onAbort = () => {
      mistakeLimitWaiters.delete(recoveryId);
      notifyGate({
        action: 'remove',
        kind: 'mistake_limit',
        id: recoveryId,
        threadId: params.threadId,
      });
      settle(() => resolve({ action: 'stop', message: '已中止生成。' }));
    };
    params.signal.addEventListener('abort', onAbort, { once: true });
    mistakeLimitWaiters.set(recoveryId, {
      fn: (d) => {
        params.signal.removeEventListener('abort', onAbort);
        mistakeLimitWaiters.delete(recoveryId);
        settle(() => resolve(d));
      },
      threadId: params.threadId,
      createdAt: Date.now(),
      payload: {
        recoveryId,
        consecutiveFailures: params.consecutiveFailures,
        threshold: params.threshold,
      },
    });
    // info 挂起成功通知观察者（持久化联动数据源）
    notifyGate({
      action: 'add',
      kind: 'mistake_limit',
      id: recoveryId,
      threadId: params.threadId,
      createdAt: Date.now(),
      request: {
        recoveryId,
        consecutiveFailures: params.consecutiveFailures,
        threshold: params.threshold,
      },
    });
  });
}
let waitMistakeLimitSeq = 0;

/** 由 RPC 通道解析错误上限恢复（无对应等待器时返回 false） */
export function resolveMistakeLimit(
  recoveryId: string,
  action: 'continue' | 'stop' | 'hint',
  hint: string,
): boolean {
  const entry = mistakeLimitWaiters.get(recoveryId);
  if (!entry) {
    return false;
  }
  mistakeLimitWaiters.delete(recoveryId);
  notifyGate({
    action: 'remove',
    kind: 'mistake_limit',
    id: recoveryId,
    threadId: entry.threadId,
  });
  entry.fn(
    action === 'continue'
      ? { action: 'continue' }
      : action === 'hint'
        ? { action: 'hint', userText: hint }
        : { action: 'stop' },
  );
  return true;
}

// ── 首包预警决策门 ──

let waitFirstChunkGateSeq = 0;

/**
 * 发起首包预警决策等待（预警到点暂停 600s 终止倒计时，弹窗询问用户继续等待/立即终止）
 * 决策超时按「继续等待」默认结算：预警语义是提示而非拦截，用户无操作时不擅自终止轮次
 */
export function waitFirstChunkGate(params: {
  threadId: string;
  signal: AbortSignal;
  emit: (payload: {
    gateId: string;
    warnMs: number;
    terminateMs: number;
  }) => void;
  warnMs: number;
  terminateMs: number;
  /** 决策超时窗口（毫秒；>0 启用，超时按继续等待默认结算） */
  decisionTimeoutMs?: number;
}): Promise<FirstChunkGateDecision> {
  const gateId = key(params.threadId, 'fcg', waitFirstChunkGateSeq++);
  return new Promise((resolve) => {
    if (params.signal.aborted) {
      resolve({ action: 'stop' });
      return;
    }
    // info 已中止轮次不再下发决策载荷（先查 aborted 再 emit），防悬空弹窗
    params.emit({
      gateId,
      warnMs: params.warnMs,
      terminateMs: params.terminateMs,
    });
    // info 决策超时按继续等待结算（预警是提示语义；终止倒计时仍在跑，不放大风险）
    const settle = armDecisionTimeout(params.decisionTimeoutMs ?? 0, () => {
      params.signal.removeEventListener('abort', onAbort);
      firstChunkGateWaiters.delete(gateId);
      notifyGate({
        action: 'remove',
        kind: 'first_chunk_gate',
        id: gateId,
        threadId: params.threadId,
      });
      resolve({ action: 'continue' });
    });
    const onAbort = () => {
      firstChunkGateWaiters.delete(gateId);
      notifyGate({
        action: 'remove',
        kind: 'first_chunk_gate',
        id: gateId,
        threadId: params.threadId,
      });
      settle(() => resolve({ action: 'stop' }));
    };
    params.signal.addEventListener('abort', onAbort, { once: true });
    firstChunkGateWaiters.set(gateId, {
      fn: (d) => {
        params.signal.removeEventListener('abort', onAbort);
        firstChunkGateWaiters.delete(gateId);
        settle(() => resolve(d));
      },
      threadId: params.threadId,
      createdAt: Date.now(),
      payload: {
        gateId,
        warnMs: params.warnMs,
        terminateMs: params.terminateMs,
      },
    });
    // info 挂起成功通知观察者（持久化联动数据源）
    notifyGate({
      action: 'add',
      kind: 'first_chunk_gate',
      id: gateId,
      threadId: params.threadId,
      createdAt: Date.now(),
      request: {
        gateId,
        warnMs: params.warnMs,
        terminateMs: params.terminateMs,
      },
    });
  });
}

/** 由 RPC 通道解析首包预警决策（无对应等待器时返回 false） */
export function resolveFirstChunkGate(
  gateId: string,
  action: 'continue' | 'stop',
): boolean {
  const entry = firstChunkGateWaiters.get(gateId);
  if (!entry) {
    return false;
  }
  firstChunkGateWaiters.delete(gateId);
  notifyGate({
    action: 'remove',
    kind: 'first_chunk_gate',
    id: gateId,
    threadId: entry.threadId,
  });
  entry.fn(action === 'continue' ? { action: 'continue' } : { action: 'stop' });
  return true;
}

// ── 主轮门终态收敛 ──

/**
 * 收敛指定线程的「主轮」交互门（轮次终态时调用，防死审批卡残留）：
 * 仅清理无子任务归属的门（审批无 agentId / 用户输入 agentId=ide-agent 默认值 /
 * 计划提问与错误上限为主轮专属）；子任务门（agentId=ta-N）与团队门（agentId=任务 id）
 * 可存活于主轮 completed 之后，不得误杀。
 */
export function abortMainThreadWaitersForThread(threadId: string): void {
  for (const [id, entry] of [...approvalWaiters]) {
    if (entry.threadId === threadId && entry.agentId == null) {
      approvalWaiters.delete(id);
      notifyGate({ action: 'remove', kind: 'tool_approval', id, threadId });
      notifyToolApprovalResolved({
        threadId: entry.threadId,
        approvalId: id,
        toolName: entry.request.toolName,
        approved: false,
        outcome: 'cancelled',
        reason: '轮次已结束',
      });
      entry.fn(false, 'cancelled');
    }
  }
  for (const [id, entry] of [...userInputWaiters]) {
    if (entry.threadId === threadId && entry.request.agentId === 'ide-agent') {
      userInputWaiters.delete(id);
      notifyGate({ action: 'remove', kind: 'user_input', id, threadId });
      entry.fn({ data: {}, aborted: true });
    }
  }
  for (const [id, entry] of [...planQuestionWaiters]) {
    if (entry.threadId === threadId) {
      planQuestionWaiters.delete(id);
      notifyGate({ action: 'remove', kind: 'plan_question', id, threadId });
      entry.fn({ answerText: '', skipped: true });
    }
  }
  for (const [id, entry] of [...mistakeLimitWaiters]) {
    if (entry.threadId === threadId) {
      mistakeLimitWaiters.delete(id);
      notifyGate({ action: 'remove', kind: 'mistake_limit', id, threadId });
      entry.fn({ action: 'stop', message: '已中止生成。' });
    }
  }
}
