/**
 * agentInteractionCore — IDE 内置 agent 交互门纯核心
 * 参考洋葱圈分层：纯逻辑 + 等待器注册表，不含任何 IO/IPC 依赖（Service 层组装，Rpc 层解析）
 * 四类门：工具审批（Bash/Write）/ 用户输入 / 计划提问 / 连续失败上限
 */

// info 门观察者事件类型（持久化联动数据源；类型来自续跑纯核）
import type { PendingGateEvent } from './gateResumeCore';
// info 审批对话框与显示租约联动：等待回答时允许休眠，回答后恢复轮次持有
import {
  pauseComputerDisplayForDialog,
  resumeComputerDisplayAfterDialog,
} from '../computer/displayLifecycle';
// info 会话范围审批记忆（approve-for-session 数据面：命中免审批 / 决策记录 / 会话结束失效）
import {
  buildApprovalMemoryKey,
  hasSessionApprovalKey,
  markApprovalKeyForSession,
} from '../../core/tools/approvalSessionMemory';
// info 用户输入表单语义（字段类型/校验/备注）与主进程权威校验共用同一套纯逻辑
import {
  buildUserInputTimeoutAnswers,
  coerceUserInputAnswers,
  coerceUserInputOptionNotes,
  resolveUserInputFields,
  resolveUserInputQuestion,
  resolveUserInputQuestions,
  validateUserInputForm,
  type UserInputAnswers,
  type UserInputDefaultValue,
  type UserInputFieldKind,
  type UserInputOptionNote,
  type UserInputValidation,
} from '../../../../../shared/ide/userInputForm';

/** 工具审批请求载荷（与渲染层 ChatStreamPayload.tool_approval_request 一致） */
export type InteractionApprovalRequest = {
  approvalId: string;
  toolName: string;
  command?: string;
  path?: string;
  /** 可读动作摘要（能力工具等无命令/路径形态的工具在审批卡展示） */
  detail?: string;
};

/** 用户输入问题（与渲染层 AgentUserInputQuestion 一致；新字段均可选，缺省等价单选） */
export type InteractionUserQuestion = {
  id: string;
  header: string;
  question: string;
  options: { label: string; description: string }[];
  kind?: UserInputFieldKind;
  multiple?: boolean;
  validation?: UserInputValidation;
  placeholder?: string;
  help?: string;
  defaultValue?: UserInputDefaultValue;
  allowOther?: boolean;
  allowNotes?: boolean;
};

/** 用户输入请求（与渲染层 AgentUserInputRequest 一致） */
export type InteractionUserInputRequest = {
  requestId: string;
  agentId: string;
  agentTitle: string;
  questions: InteractionUserQuestion[];
  createdAt: number;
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

/** 工具审批等待器 */
type ApprovalWaiter = (approved: boolean) => void;
/** 用户输入等待器（选项备注可选，仅在有内容时回传） */
type UserInputWaiter = (payload: {
  answers: UserInputAnswers;
  optionNotes?: UserInputOptionNote[];
}) => void;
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
      entry.fn(false);
    }
  }
  for (const [id, entry] of [...userInputWaiters]) {
    if (entry.threadId === threadId) {
      userInputWaiters.delete(id);
      notifyGate({ action: 'remove', kind: 'user_input', id, threadId });
      entry.fn({ answers: { _status: 'aborted' } });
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

/** 发起工具审批等待（返回 Promise；用户响应/中止/决策超时后 resolve） */
export function waitToolApproval(params: {
  threadId: string;
  signal: AbortSignal;
  emit: (req: InteractionApprovalRequest) => void;
  toolName: string;
  command?: string;
  path?: string;
  /** 可读动作摘要（能力工具等无命令/路径形态的工具在审批卡展示） */
  detail?: string;
  /** 调用入参（approve-for-session 参数模式记忆键；对象/数组按稳定序列化摘要） */
  args?: Record<string, unknown>;
  /** 子任务审批标识（存在时渲染层审批卡标注「来自子任务」，跨线程恢复时透传） */
  agentId?: string;
  /** 决策超时窗口（毫秒；>0 启用，超时按中止默认拒绝结算） */
  decisionTimeoutMs?: number;
}): Promise<boolean> {
  const id = key(params.threadId, 'ta', waitToolApprovalSeq++);
  return new Promise<boolean>((resolve) => {
    if (params.signal.aborted) {
      resolve(false);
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
      resolve(true);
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
      params.emit(request);
      // info 审批卡已展示：等待用户回答期间释放显示持有
      pauseComputerDisplayForDialog(params.threadId);
      // info 决策超时守卫：超时按中止默认（拒绝）结算并提升队头，防审批卡挂死整轮
      const settle = armDecisionTimeout(params.decisionTimeoutMs ?? 0, () => {
        params.signal.removeEventListener('abort', onAbort);
        resumeComputerDisplayAfterDialog(params.threadId);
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
        resolve(false);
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
        denyQueuedApprovals(params.threadId);
        settle(() => {
          resumeComputerDisplayAfterDialog(params.threadId);
          resolve(false);
        });
      };
      params.signal.addEventListener('abort', onAbort, { once: true });
      approvalWaiters.set(id, {
        fn: (approved) => {
          params.signal.removeEventListener('abort', onAbort);
          approvalWaiters.delete(id);
          if (activeApprovalIdByThread.get(params.threadId) === id) {
            activeApprovalIdByThread.delete(params.threadId);
          }
          // info 活门完成后提升队头：串行下 UI 依次展示下一张审批卡
          settle(() => {
            resumeComputerDisplayAfterDialog(params.threadId);
            resolve(approved);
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
          resolve(false);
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
        resolve(false);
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
  entry.fn(approved);
  return true;
}

// ── 用户输入门 ──

/** 单选/多选选项上限（文本/数字问题不需要选项） */
const USER_INPUT_MAX_OPTIONS = 6;

/** 把已解析问题转成交互门载荷（选择类补齐选项约束） */
function toInteractionQuestion(
  resolved: ReturnType<typeof resolveUserInputQuestion>,
  index: number,
): InteractionUserQuestion | null {
  if (!resolved) {
    return null;
  }
  const isSelect = resolved.kind === 'select';
  const isChoice =
    resolved.kind === 'single' || resolved.kind === 'multiple' || isSelect;
  const maxOptions = isSelect ? 20 : USER_INPUT_MAX_OPTIONS;
  const minOptions = isSelect ? 1 : 2;
  const options = isChoice
    ? resolved.options.slice(0, maxOptions).map((option) => ({
        label: option.label,
        description: option.description,
      }))
    : [];
  if (isChoice && options.length < minOptions) {
    return null;
  }
  const defaultHeader = (question: string): string =>
    /[\u4e00-\u9fff]/.test(question)
      ? `问题 ${index + 1}`
      : `Question ${index + 1}`;
  return {
    id: resolved.id,
    header:
      resolved.header || (resolved.label ? '' : defaultHeader(resolved.question)),
    question: resolved.question,
    options,
    kind: resolved.kind,
    validation: resolved.validation,
    ...(resolved.placeholder ? { placeholder: resolved.placeholder } : {}),
    ...(resolved.help ? { help: resolved.help } : {}),
    ...(resolved.defaultValue !== undefined
      ? { defaultValue: resolved.defaultValue }
      : {}),
    allowOther: resolved.allowOther,
    allowNotes: resolved.allowNotes,
  };
}

/** 归一化用户输入问题（兼容旧的 questions+options，新增字段全部可选） */
export function normalizeInteractionQuestions(raw: unknown): {
  ok: boolean;
  questions: InteractionUserQuestion[];
  error?: string;
} {
  const rawQuestions = Array.isArray(raw) ? raw : [];
  if (rawQuestions.length === 0) {
    return {
      ok: false,
      questions: [],
      error: 'request_user_input requires 1-3 questions.',
    };
  }
  const questions = rawQuestions
    .slice(0, 3)
    .map((item, index) =>
      toInteractionQuestion(resolveUserInputQuestion(item, index), index),
    )
    .filter((q): q is InteractionUserQuestion => q !== null);
  if (questions.length === 0) {
    return {
      ok: false,
      questions: [],
      error:
        'request_user_input requires at least one valid question (2-6 options for choice fields).',
    };
  }
  return { ok: true, questions };
}

/** 归一化富表单 fields[]（name/label/type/options/required/defaultValue/help） */
export function normalizeInteractionFields(raw: unknown): {
  ok: boolean;
  questions: InteractionUserQuestion[];
  error?: string;
} {
  const rawFields = Array.isArray(raw) ? raw : [];
  if (rawFields.length === 0) {
    return {
      ok: false,
      questions: [],
      error: 'request_user_input requires at least one field.',
    };
  }
  const questions = resolveUserInputFields(rawFields, 0)
    .slice(0, 20)
    .map((resolved, index) => toInteractionQuestion(resolved, index))
    .filter((q): q is InteractionUserQuestion => q !== null);
  if (questions.length === 0) {
    return {
      ok: false,
      questions: [],
      error: 'request_user_input requires at least one valid field.',
    };
  }
  return { ok: true, questions };
}

/** 归一化工具入参：fields 优先，缺省回落到 questions */
export function normalizeInteractionInput(input: {
  questions?: unknown;
  fields?: unknown;
}): {
  ok: boolean;
  questions: InteractionUserQuestion[];
  error?: string;
} {
  return Array.isArray(input.fields) && input.fields.length > 0
    ? normalizeInteractionFields(input.fields)
    : normalizeInteractionQuestions(input.questions);
}

/**
 * 发起用户输入等待（工具 execute 内调用，阻塞到用户提交）
 */
export function waitUserInput(params: {
  threadId: string;
  signal: AbortSignal;
  emit: (req: InteractionUserInputRequest) => void;
  questions: InteractionUserQuestion[];
  agentId?: string;
  agentTitle?: string;
  /** 决策超时窗口（毫秒；>0 启用，超时按中止默认结算） */
  decisionTimeoutMs?: number;
}): Promise<string> {
  const requestId = key(params.threadId, 'ui', waitUserInputSeq++);
  const request: InteractionUserInputRequest = {
    requestId,
    agentId: params.agentId ?? 'ide-agent',
    agentTitle: params.agentTitle ?? 'IDE Agent',
    questions: params.questions,
    createdAt: Date.now(),
  };
  return new Promise<string>((resolve) => {
    const finish = (payload: {
      answers: UserInputAnswers;
      optionNotes?: UserInputOptionNote[];
    }): void => {
      // info 备注仅在存在时附带，保持旧载荷返回结构不变
      const result = {
        answers: payload.answers,
        ...(payload.optionNotes && payload.optionNotes.length > 0
          ? { optionNotes: payload.optionNotes }
          : {}),
      };
      resolve(JSON.stringify(result, null, 2));
    };
    if (params.signal.aborted) {
      finish({ answers: { _status: 'aborted' } });
      return;
    }
    // info 已中止轮次不再下发输入载荷（先查 aborted 再 emit），防悬空提问卡
    params.emit(request);
    // 决策超时守卫：有默认值的表单按默认值提交，否则按中止结算，防提问卡挂死整轮
    const settle = armDecisionTimeout(params.decisionTimeoutMs ?? 0, () => {
      params.signal.removeEventListener('abort', onAbort);
      userInputWaiters.delete(requestId);
      notifyGate({
        action: 'remove',
        kind: 'user_input',
        id: requestId,
        threadId: params.threadId,
      });
      const timeoutAnswers = buildUserInputTimeoutAnswers(
        resolveUserInputQuestions(request.questions),
      );
      finish({
        answers:
          Object.keys(timeoutAnswers).length > 0
            ? timeoutAnswers
            : { _status: 'aborted' },
      });
    });
    const onAbort = () => {
      userInputWaiters.delete(requestId);
      notifyGate({
        action: 'remove',
        kind: 'user_input',
        id: requestId,
        threadId: params.threadId,
      });
      settle(() => finish({ answers: { _status: 'aborted' } }));
    };
    params.signal.addEventListener('abort', onAbort, { once: true });
    userInputWaiters.set(requestId, {
      fn: (payload) => {
        params.signal.removeEventListener('abort', onAbort);
        userInputWaiters.delete(requestId);
        settle(() => finish(payload));
      },
      threadId: params.threadId,
      createdAt: Date.now(),
      request,
    });
    // info 挂起成功通知观察者（持久化联动数据源）
    notifyGate({
      action: 'add',
      kind: 'user_input',
      id: requestId,
      threadId: params.threadId,
      createdAt: Date.now(),
      request,
    });
  });
}
let waitUserInputSeq = 0;

/**
 * 由 RPC 通道解析用户输入（无对应等待器时返回 false）。
 * 后端按原始问题 schema 做权威校验：未通过时保留等待器，交由前端修正后重提。
 */
export function resolveUserInput(
  requestId: string,
  answers: unknown,
  optionNotes?: unknown,
): boolean {
  const entry = userInputWaiters.get(requestId);
  if (!entry) {
    return false;
  }
  const questions = resolveUserInputQuestions(entry.request.questions);
  const coercedAnswers = coerceUserInputAnswers(answers);
  if (validateUserInputForm(questions, coercedAnswers).length > 0) {
    return false;
  }
  const notes = coerceUserInputOptionNotes(optionNotes);
  userInputWaiters.delete(requestId);
  notifyGate({
    action: 'remove',
    kind: 'user_input',
    id: requestId,
    threadId: entry.threadId,
  });
  entry.fn({
    answers: coercedAnswers,
    ...(notes.length > 0 ? { optionNotes: notes } : {}),
  });
  return true;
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
      entry.fn(false);
    }
  }
  for (const [id, entry] of [...userInputWaiters]) {
    if (entry.threadId === threadId && entry.request.agentId === 'ide-agent') {
      userInputWaiters.delete(id);
      notifyGate({ action: 'remove', kind: 'user_input', id, threadId });
      entry.fn({ answers: { _status: 'aborted' } });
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
