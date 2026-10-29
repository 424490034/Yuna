/**
 * loopChatBridge — /loop 斜杠命令与轮末驱动接线
 *
 * 口径：
 * - 命令侧：/loop [轮数|时长] <提示词> 启动并立即派发首轮；无参进入 armed 待首个循环体；
 *   stop/status 回显；错误参数回显用法。命令不进 LLM 流，结果经结果回调落会话流。
 * - 轮末侧：线程轮次 completed 结算时推进状态机：continue 则延迟一拍后重派循环体，
 *   stop 则回显停止文案并推事件；失败/中止轮直接停轮。
 * - 派发遇 chat-in-flight 属轮末收敛瞬态，短重试至通道开放；持续失败达上限停轮兜底。
 * - 循环体提示词在续轮以普通用户消息形态派发（走既有落库+轮次管线，与用户手动发送同构）。
 */

import {
  parseLoopCommandArgs,
  type LoopLimitConfig,
} from './loopCommandCore';
import {
  LOOP_INTER_TURN_DELAY_MS,
  createLoopStateMachine,
  describeLoopStopReason,
  type LoopRunState,
} from './loopCommandRuntime';

/** 轮间延迟常量转发（接线方与测试统一从此处取用） */
export { LOOP_INTER_TURN_DELAY_MS };

/** 派发重试上限（通道持续不可用时的停轮兜底） */
const LOOP_DISPATCH_RETRY_MAX = 10;

/** 派发重试间隔（毫秒） */
const LOOP_DISPATCH_RETRY_MS = 200;

/** 循环状态机（进程级单例；内部按线程隔离） */
const loopMachineSingleton = createLoopStateMachine();

/** 读取循环状态机单例（chatRpc 接线与测试共用） */
export function loopMachine(): ReturnType<typeof createLoopStateMachine> {
  return loopMachineSingleton;
}

/** 桥接依赖（注入式：线程存在性/派发/落结果/推事件，单测替换 fake） */
export interface LoopChatBridgeDeps {
  /** 线程是否存在 */
  threadExists: (threadId: string) => boolean;
  /** 派发一轮对话（循环体以普通用户消息派发，走既有管线） */
  startTurn: (threadId: string, text: string) => { ok: boolean; error?: string };
  /** 命令结果落会话流并推送（与 /compact 结果同款形态由调用方实现） */
  appendResult: (threadId: string, resultText: string) => void;
  /** 结构化事件推送（loop_state 聚合事件；与渲染层事件联合类型同形） */
  pushEvent: (payload: Record<string, unknown>) => void;
}

/** 处理结论（chatRpc 命令拦截位返回值；索引签名兼容 RPC 响应体） */
export interface LoopCommandResult {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

/** 线程级派发重试定时器（停轮/线程删除时清理） */
const dispatchRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** 清理线程派发重试定时器 */
function clearDispatchRetry(threadId: string): void {
  const timer = dispatchRetryTimers.get(threadId);
  if (timer) {
    clearTimeout(timer);
    dispatchRetryTimers.delete(threadId);
  }
}

/** 上限声明文本（状态/启动回显用） */
function limitLabel(limit?: LoopLimitConfig): string {
  if (!limit) {
    return '默认上限';
  }
  return limit.kind === 'iterations' ? `${limit.iterations} 轮` : `${Math.round(limit.durationMs / 60_000)} 分钟`;
}

/** 生成循环运行态摘要文本（/loop status 回显） */
export function describeLoopStatus(threadId: string): string {
  const state: LoopRunState | null = loopMachineSingleton.getState(threadId);
  if (!state) {
    return '当前没有运行中的循环。';
  }
  const phase = state.status === 'armed' ? '待循环体' : `循环体：${state.prompt ?? ''}`;
  return `循环运行中（已完成 ${state.completedRounds} 轮 / 上限 ${limitLabel(state.limit ? (state.limit.kind === 'iterations' ? { kind: 'iterations', iterations: state.limit.maxRounds } : { kind: 'duration', durationMs: state.limit.totalDurationMs }) : undefined)}）\n${phase}`;
}

/** 停止循环并落停止文案（/loop stop 与异常停轮共用） */
function stopLoopWithMessage(
  deps: LoopChatBridgeDeps,
  threadId: string,
  message: string,
): void {
  clearDispatchRetry(threadId);
  const stopped = loopMachineSingleton.stop(threadId);
  deps.appendResult(threadId, message);
  // info 停轮推送 loop_state 聚合事件（无 status=清除态，渲染层状态行零痕迹）
  deps.pushEvent({ type: 'loop_state', threadId, ...(stopped ? { round: stopped.completedRounds } : {}) });
}

/**
 * /loop 命令处理入口（chatRpc startChatSend 拦截位调用）
 *
 * @param deps 桥接依赖
 * @param threadId 线程 id
 * @param args 斜杠命令参数词元
 * @returns 处理结论（受理成功由异步派发与落结果收尾）
 */
export function handleLoopCommand(
  deps: LoopChatBridgeDeps,
  threadId: string,
  args: string[],
): LoopCommandResult {
  const parsed = parseLoopCommandArgs(args);
  if (parsed.kind === 'error') {
    deps.appendResult(threadId, `${parsed.message}\n提示：循环体将重复发送，请给出可重复执行的提示词。`);
    return { ok: false, error: 'loop-args-invalid' };
  }
  if (parsed.kind === 'stop') {
    const stopped = loopMachineSingleton.stop(threadId);
    clearDispatchRetry(threadId);
    if (!stopped) {
      deps.appendResult(threadId, '当前没有运行中的循环。');
      return { ok: true };
    }
    deps.appendResult(threadId, `循环已停止（此前已完成 ${stopped.completedRounds} 轮）。`);
    // info 停止推送 loop_state 聚合事件（无 status=清除态；已完成轮数随行）
    deps.pushEvent({ type: 'loop_state', threadId, round: stopped.completedRounds });
    return { ok: true };
  }
  if (parsed.kind === 'status') {
    deps.appendResult(threadId, describeLoopStatus(threadId));
    return { ok: true };
  }
  // start：线程存在性校验（与普通发送同款）
  if (!deps.threadExists(threadId)) {
    return { ok: false, error: 'thread-not-found' };
  }
  if (parsed.kind === 'start' && parsed.prompt) {
    // 有循环体：启动并立即派发首轮
    const started = loopMachineSingleton.start(threadId, parsed.limit ?? { kind: 'iterations', iterations: Number.MAX_SAFE_INTEGER }, Date.now());
    const submitted = loopMachineSingleton.onIdleSubmit(threadId, parsed.prompt);
    if (!started || !submitted) {
      return { ok: false, error: 'loop-start-failed' };
    }
    // info 启动推送 loop_state 聚合事件（running + 已完成轮数与轮数上限；渲染层状态行数据源）
    deps.pushEvent({
      type: 'loop_state',
      threadId,
      status: 'running',
      round: submitted.completedRounds,
      ...(submitted.limit ? { maxRounds: submitted.limit.maxRounds } : {}),
    });
    deps.appendResult(
      threadId,
      `循环已启动（上限 ${limitLabel(parsed.limit)}）。循环体每轮自动重发；执行 /loop stop 可停止。`,
    );
    const dispatch = deps.startTurn(threadId, parsed.prompt);
    if (!dispatch.ok) {
      // 首轮即被拒：回滚启动态，交由用户稍后重试
      loopMachineSingleton.stop(threadId);
      return { ok: false, error: dispatch.error ?? 'loop-dispatch-failed' };
    }
    return { ok: true };
  }
  // 无循环体：进入 armed，等待用户下一条空闲提交成为循环体
  const started = loopMachineSingleton.start(threadId, parsed.limit ?? { kind: 'iterations', iterations: Number.MAX_SAFE_INTEGER }, Date.now());
  if (!started) {
    return { ok: false, error: 'loop-start-failed' };
  }
  deps.appendResult(threadId, '循环已就绪。请发送循环体提示词，下一条消息将作为每轮重复发送的循环体；执行 /loop stop 可停止。');
  return { ok: true };
}

/** 轮末结算续跑派发（带 chat-in-flight 短重试；失败达上限停轮兜底） */
function dispatchNextRound(
  deps: LoopChatBridgeDeps,
  threadId: string,
  prompt: string,
  attempt: number,
): void {
  const state = loopMachineSingleton.getState(threadId);
  if (!state || state.status !== 'running' || !state.prompt) {
    return;
  }
  clearDispatchRetry(threadId);
  const dispatch = deps.startTurn(threadId, prompt);
  if (dispatch.ok) {
    return;
  }
  // info 通道瞬态不可用（chat-in-flight）：短重试；持续失败达上限停轮兜底防循环悬挂
  if (dispatch.error === 'chat-in-flight' && attempt < LOOP_DISPATCH_RETRY_MAX) {
    const timer = setTimeout(() => {
      dispatchRetryTimers.delete(threadId);
      dispatchNextRound(deps, threadId, prompt, attempt + 1);
    }, LOOP_DISPATCH_RETRY_MS);
    dispatchRetryTimers.set(threadId, timer);
    return;
  }
  stopLoopWithMessage(deps, threadId, `派发下一轮失败（${dispatch.error ?? '未知原因'}），已停止循环。`);
}

/**
 * 轮末结算推进（onSettled completed 分支调用；仅循环轮应触发）
 *
 * @param deps 桥接依赖
 * @param threadId 线程 id
 * @param outcome 本轮终态
 * @param nowMs 当前时刻
 */
export function settleLoopTurn(
  deps: LoopChatBridgeDeps,
  threadId: string,
  outcome: 'completed' | 'failed' | 'aborted',
  nowMs: number,
): void {
  const current = loopMachineSingleton.getState(threadId);
  // 未启动循环的线程零扰动；armed 态无循环体不参与轮末驱动
  if (!current || current.status !== 'running' || !current.prompt) {
    return;
  }
  const prompt = current.prompt;
  const settled = loopMachineSingleton.onTurnSettled(threadId, outcome, nowMs);
  if (settled.decision.action === 'stop') {
    stopLoopWithMessage(
      deps,
      threadId,
      describeLoopStopReason(settled.decision.stopReason, settled.decision.params),
    );
    return;
  }
  // info continue：轮间延迟后重派循环体（给用户留插话/中止窗口）
  // info 续轮推送 loop_state 聚合事件（running + 已完成轮数与轮数上限）
  deps.pushEvent({
    type: 'loop_state',
    threadId,
    status: 'running',
    round: settled.state?.completedRounds ?? 0,
    ...(settled.state?.limit ? { maxRounds: settled.state.limit.maxRounds } : {}),
  });
  const timer = setTimeout(() => {
    dispatchRetryTimers.delete(threadId);
    dispatchNextRound(deps, threadId, prompt, 0);
  }, LOOP_INTER_TURN_DELAY_MS);
  dispatchRetryTimers.set(threadId, timer);
}

/** 查询线程是否处于循环运行中（armed 不算运行，无轮末驱动） */
export function isLoopRunning(threadId: string): boolean {
  const state = loopMachineSingleton.getState(threadId);
  return !!state && state.status === 'running' && !!state.prompt;
}
