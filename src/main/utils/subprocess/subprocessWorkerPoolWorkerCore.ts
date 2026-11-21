// info 子进程工作池 worker 生命周期：归还复用、空闲回收、退出清理与终止跟踪

import {
  isWorkerHealthy,
  type PoolRuntimeState,
  type PoolWorkerRecord,
} from './subprocessWorkerPoolLifecycleCore'

/** 统计忙碌 worker 数 */
export function countBusyWorkers(state: PoolRuntimeState): number {
  let busy = 0
  for (const record of state.records.values()) {
    if (record.busy) {
      busy += 1
    }
  }
  return busy
}

/** 判断池是否已完成全部清理 */
export function isPoolRuntimeIdle(state: PoolRuntimeState): boolean {
  return state.records.size === 0 && state.creating === 0 && state.pendingStops.size === 0
}

/** 关闭流程中标记忙碌 worker 排空并终止空闲 worker */
export function closeIdleWorkers(state: PoolRuntimeState): void {
  for (const record of [...state.records.values()]) {
    if (record.busy) {
      record.draining = true
      continue
    }
    terminateWorker(state, record)
  }
}

/** 租约归还后复用、回收或终止 worker */
export function releaseWorker(state: PoolRuntimeState, record: PoolWorkerRecord): void {
  state.activeLeases = Math.max(0, state.activeLeases - 1)
  record.busy = false
  if (record.dead || !state.records.has(record.id)) {
    state.dispatch()
    state.onSettled()
    return
  }
  if (state.isClosed() || record.draining) {
    terminateWorker(state, record)
    state.dispatch()
    return
  }
  if (!isWorkerHealthy(record.client)) {
    handleWorkerExit(state, record, `worker ${record.id} 已退出`)
    return
  }
  state.dispatch()
  if (!record.busy && state.records.has(record.id)) {
    armIdle(state, record)
  }
}

/** 处理 worker 意外退出：移除记录、通知租约并补位 */
export function handleWorkerExit(
  state: PoolRuntimeState,
  record: PoolWorkerRecord,
  reason: string,
): void {
  if (state.records.get(record.id) !== record) {
    return
  }
  forgetWorker(state, record)
  if (!state.isClosed()) {
    state.lifecycle.noteCrash()
  }
  const handlers = [...record.exitHandlers]
  record.exitHandlers.clear()
  for (const handler of handlers) {
    handler(reason)
  }
  state.dispatch()
  state.onSettled()
}

/** 主动终止 worker 并跟踪关闭完成 */
export function terminateWorker(state: PoolRuntimeState, record: PoolWorkerRecord): void {
  if (state.records.get(record.id) !== record) {
    return
  }
  forgetWorker(state, record)
  const stop = record.client.stop().catch(() => undefined)
  state.pendingStops.add(stop)
  void stop.then(() => {
    state.pendingStops.delete(stop)
    state.onSettled()
  })
}

/** 为空闲 worker 启动回收定时器 */
function armIdle(state: PoolRuntimeState, record: PoolWorkerRecord): void {
  if (state.idleTimeoutMs <= 0 || record.busy || record.dead || state.isClosed()) {
    return
  }
  clearIdle(record)
  const timer = setTimeout(() => {
    record.idleTimer = undefined
    if (
      record.busy ||
      record.dead ||
      state.isClosed() ||
      state.records.get(record.id) !== record
    ) {
      return
    }
    if (!isWorkerHealthy(record.client)) {
      handleWorkerExit(state, record, `worker ${record.id} 已退出`)
      return
    }
    state.lifecycle.noteIdleReclaimed()
    terminateWorker(state, record)
  }, state.idleTimeoutMs)
  timer.unref?.()
  record.idleTimer = timer
}

/** 清除空闲回收定时器 */
function clearIdle(record: PoolWorkerRecord): void {
  if (record.idleTimer) {
    clearTimeout(record.idleTimer)
    record.idleTimer = undefined
  }
}

/** 移除并从记录表分离 worker */
function forgetWorker(state: PoolRuntimeState, record: PoolWorkerRecord): void {
  clearIdle(record)
  record.dead = true
  state.records.delete(record.id)
}
