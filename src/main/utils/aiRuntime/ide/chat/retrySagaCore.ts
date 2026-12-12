/**
 * retrySagaCore — 自动重试 saga 的取消/续跑身份/收口纯状态机。
 *
 * 背景：自动重试在「退避等待 → 在途请求 → 排队续跑」多个阶段存活，任一阶段被取消
 * 都必须让 saga 收口（清重试指示器、释放 prompt 等待），否则指示器与 prompt() 永久挂起。
 *
 * 不变式：
 * - 取消标记一旦置位，后续武装的等待直接以已取消开始，绝不再发下一次尝试；
 * - 每次续跑携带身份号，取消 / 新 saga / 被丢弃的派发都使旧身份失效；
 * - 收口幂等：任一路径先关闭后，再次关闭为 no-op（返回 0），不会重复结算。
 *
 * 本模块只维护状态，不直接发事件；收口事件由调用方按返回值发布。
 */

/** 自动重试 saga 状态（按线程存活，跨递归续跑共享） */
export interface RetrySagaState {
  /** 当前已进入的重试尝试序号（0 表示 saga 未开启） */
  attempt: number;
  /** 取消标记：开启期间收到取消即置位，直到下一次新 saga 开启才复位 */
  cancelRequested: boolean;
  /** 续跑身份号：每次开启 / 调度续跑均递增，丢弃旧身份即可作废旧派发 */
  continuation: number;
  /** 当前退避等待的中止控制器（取消时据此打断等待） */
  waitController?: AbortController;
  /** 是否已收口（收口后允许在下一 saga 重新开启） */
  closed: boolean;
}

/** 创建空 saga 状态（未开启）。 */
export function createRetrySaga(): RetrySagaState {
  return {
    attempt: 0,
    cancelRequested: false,
    continuation: 0,
    closed: true,
  };
}

/**
 * 开启（或推进）一次重试尝试。
 * 首次尝试（attemptNumber<=1）视为新 saga：复位取消标记并递增 saga 身份。
 * @param saga saga 状态（原地更新）
 * @param attemptNumber 本次尝试序号（1 起）
 */
export function openRetrySagaAttempt(
  saga: RetrySagaState,
  attemptNumber: number,
): void {
  if (attemptNumber <= 1) {
    saga.cancelRequested = false;
    saga.continuation += 1;
  }
  saga.attempt = Math.max(1, attemptNumber);
  saga.closed = false;
  saga.waitController = undefined;
}

/**
 * 请求取消当前 saga：标记取消并打断正在进行的退避等待。
 * 未开启或已收口时为 no-op（不会误标下一次 saga）。
 * @param saga saga 状态
 */
export function requestRetryCancel(saga: RetrySagaState): void {
  if (saga.attempt <= 0) {
    return;
  }
  saga.cancelRequested = true;
  saga.waitController?.abort();
}

/**
 * 武装一次退避等待，返回其信号；若取消已先到，返回的信号为已中止状态。
 * @param saga saga 状态
 * @returns 本次等待可监听的中止信号
 */
export function armRetryWait(saga: RetrySagaState): AbortSignal {
  saga.waitController?.abort();
  const controller = new AbortController();
  saga.waitController = controller;
  if (saga.cancelRequested) {
    controller.abort();
  }
  return controller.signal;
}

/**
 * 释放指定等待（仅当仍是当前等待时清空，避免误清后武装的等待）。
 * @param saga saga 状态
 * @param signal 等待信号
 */
export function releaseRetryWait(
  saga: RetrySagaState,
  signal: AbortSignal,
): void {
  if (saga.waitController?.signal === signal) {
    saga.waitController = undefined;
  }
}

/**
 * 调度一次续跑并返回其身份号；后续以 {@link shouldRunRetryContinuation} 校验是否仍应执行。
 * @param saga saga 状态
 * @returns 本次续跑身份号
 */
export function nextRetryContinuation(saga: RetrySagaState): number {
  saga.continuation += 1;
  return saga.continuation;
}

/**
 * 续跑是否仍应执行：身份仍为最新、未被取消、saga 仍开启。
 * @param saga saga 状态
 * @param id 本次续跑身份号
 */
export function shouldRunRetryContinuation(
  saga: RetrySagaState,
  id: number,
): boolean {
  return saga.continuation === id && !saga.cancelRequested && saga.attempt > 0;
}

/**
 * 因取消/丢弃而收口 saga：返回被收口的尝试序号（>0 表示确实关闭了一次开启的 saga，
 * 调用方据此发布一次终态；0 表示早已收口，为 no-op）。
 * @param saga saga 状态
 */
export function endCancelledRetry(saga: RetrySagaState): number {
  if (saga.attempt <= 0) {
    return 0;
  }
  const attempt = saga.attempt;
  saga.attempt = 0;
  saga.closed = true;
  saga.waitController = undefined;
  return attempt;
}

/**
 * 正常结束 / 成功收口 saga（不发布取消终态）：清空尝试与取消标记。
 * @param saga saga 状态
 */
export function resolveRetrySaga(saga: RetrySagaState): void {
  saga.attempt = 0;
  saga.cancelRequested = false;
  saga.closed = true;
  saga.waitController = undefined;
}

/**
 * saga 是否仍开启（有未收口的重试尝试）。
 * @param saga saga 状态
 */
export function isRetrySagaOpen(saga: RetrySagaState): boolean {
  return saga.attempt > 0;
}
