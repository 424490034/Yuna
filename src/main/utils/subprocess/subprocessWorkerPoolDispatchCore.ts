// info 子进程工作池调度：排队、空闲交付、容量内启动与崩溃补位

import { JsonlWorkerClient } from './subprocessWorkerCore'
import {
  isWorkerHealthy,
  type PoolRuntimeState,
  type PoolWaiter,
  type PoolWorkerRecord,
} from './subprocessWorkerPoolLifecycleCore'
import { createSubprocessWorkerLease } from './subprocessWorkerPoolLeaseCore'
import { handleWorkerExit, releaseWorker } from './subprocessWorkerPoolWorkerCore'

/** 加入等待队列并立即尝试分发 */
export function enqueueWaiter(state: PoolRuntimeState, waiter: PoolWaiter): void {
  state.waiters.push(waiter)
  dispatchWaiters(state)
}

/** 分发等待者：优先复用空闲 worker，其次在容量内新建 */
export function dispatchWaiters(state: PoolRuntimeState): void {
  if (state.isClosed() || state.dispatching) {
    return
  }
  state.dispatching = true
  try {
    while (state.waiters.length > 0) {
      const waiter = state.waiters[0]
      if (!waiter) {
        return
      }
      if (waiter.settled) {
        state.waiters.shift()
        continue
      }
      const idle = findIdle(state)
      if (idle) {
        state.waiters.shift()
        deliver(state, idle, waiter)
        continue
      }
      if (state.records.size + state.creating < state.maxSize) {
        state.waiters.shift()
        void spawnFor(state, waiter)
        continue
      }
      return
    }
  } finally {
    state.dispatching = false
  }
}

/** 查找健康空闲 worker，顺带清理已退出记录 */
function findIdle(state: PoolRuntimeState): PoolWorkerRecord | undefined {
  for (const record of [...state.records.values()]) {
    if (record.busy || record.dead) {
      continue
    }
    if (!isWorkerHealthy(record.client)) {
      handleWorkerExit(state, record, `worker ${record.id} 已退出`)
      continue
    }
    return record
  }
  return undefined
}

/** 把空闲 worker 交付给等待者 */
function deliver(state: PoolRuntimeState, record: PoolWorkerRecord, waiter: PoolWaiter): void {
  if (waiter.settled) {
    return
  }
  if (record.idleTimer) {
    clearTimeout(record.idleTimer)
    record.idleTimer = undefined
  }
  record.busy = true
  const lease = createSubprocessWorkerLease(record, {
    onRequestSucceeded: () => state.lifecycle.noteRequestSucceeded(),
    onRequestFailed: () => state.lifecycle.noteRequestFailed(),
    onWorkerExit: (target, reason) => handleWorkerExit(state, target, reason),
    onRelease: (target) => releaseWorker(state, target),
  })
  state.activeLeases += 1
  if (waiter.settled) {
    lease.release()
    return
  }
  waiter.settled = true
  if (waiter.timer) {
    clearTimeout(waiter.timer)
    waiter.timer = undefined
  }
  waiter.resolve(lease)
}

/** 创建真实 worker 并交付等待者 */
async function spawnFor(state: PoolRuntimeState, waiter: PoolWaiter): Promise<void> {
  state.creating += 1
  try {
    await state.lifecycle.waitBeforeSpawn()
    if (waiter.settled || state.isClosed()) {
      return
    }
    const replacement = state.lifecycle.beginSpawn()
    let client: JsonlWorkerClient
    try {
      client = new JsonlWorkerClient(state.workerOptions)
    } catch (error) {
      state.lifecycle.noteSpawnFailure(replacement)
      throw error
    }
    state.lifecycle.noteCreated(replacement)
    if (waiter.settled || state.isClosed()) {
      await client.stop()
      return
    }
    const record: PoolWorkerRecord = {
      id: `subprocess-worker-${(state.nextWorkerId += 1)}`,
      client,
      busy: false,
      dead: false,
      draining: false,
      exitHandlers: new Set(),
    }
    state.records.set(record.id, record)
    deliver(state, record, waiter)
  } catch (error) {
    if (!waiter.settled) {
      waiter.settled = true
      if (waiter.timer) {
        clearTimeout(waiter.timer)
        waiter.timer = undefined
      }
      const index = state.waiters.indexOf(waiter)
      if (index >= 0) {
        state.waiters.splice(index, 1)
      }
      waiter.reject(error instanceof Error ? error : new Error(String(error)))
    }
  } finally {
    state.creating -= 1
    dispatchWaiters(state)
    state.onSettled()
  }
}
