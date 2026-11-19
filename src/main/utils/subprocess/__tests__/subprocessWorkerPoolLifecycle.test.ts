// info 子进程工作池生命周期测试：重启退避、空闲回收、drain、关闭清理与聚合状态

import { SubprocessWorkerPoolLifecycle } from '../subprocessWorkerPoolLifecycleCore'
import {
  SubprocessWorkerPool,
  type SubprocessWorkerPoolOptions,
} from '../subprocessWorkerPoolCore'
import { createPoolWorkerFixture, type PoolWorkerFixture } from './helpers/poolWorkerFixture'

jest.setTimeout(20_000)

/** 临时 worker 夹具 */
let fixture: PoolWorkerFixture
/** 已创建的池 */
const pools: SubprocessWorkerPool[] = []

/** 等待条件满足 */
async function waitFor(condition: () => boolean, timeoutMs = 3000): Promise<void> {
  const startedAt = Date.now()
  while (!condition()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('等待工作池状态超时')
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 10))
  }
}

/** 创建测试池 */
function createPool(overrides: Partial<SubprocessWorkerPoolOptions> = {}): SubprocessWorkerPool {
  const pool = new SubprocessWorkerPool({
    worker: {
      command: process.execPath,
      args: [fixture.workerPath],
      requestTimeoutMs: 2000,
    },
    idleTimeoutMs: 10_000,
    acquireTimeoutMs: 3000,
    restartBackoffMs: 10,
    maxRestartBackoffMs: 40,
    ...overrides,
  })
  pools.push(pool)
  return pool
}

beforeAll(() => {
  fixture = createPoolWorkerFixture()
})

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.shutdown('测试清理')))
})

afterAll(() => {
  fixture.dispose()
})

it('崩溃退避按指数增长并在成功后复位', () => {
  const lifecycle = new SubprocessWorkerPoolLifecycle({
    restartBackoffMs: 10,
    maxRestartBackoffMs: 25,
  })

  expect(lifecycle.nextSpawnDelayMs()).toBe(0)
  lifecycle.noteCrash()
  expect(lifecycle.nextSpawnDelayMs()).toBe(10)
  lifecycle.noteCrash()
  expect(lifecycle.nextSpawnDelayMs()).toBe(20)
  lifecycle.noteCrash()
  expect(lifecycle.nextSpawnDelayMs()).toBe(25)

  lifecycle.noteRequestSucceeded()
  expect(lifecycle.nextSpawnDelayMs()).toBe(0)

  const firstReplacement = lifecycle.beginSpawn()
  lifecycle.noteCreated(firstReplacement)
  expect(firstReplacement).toBe(true)
  expect(lifecycle.snapshot()).toMatchObject({ created: 1, restarted: 1, crashed: 3 })
})

it('空闲超时后回收 worker', async () => {
  const pool = createPool({ maxSize: 1, idleTimeoutMs: 80 })
  await pool.run('echo', { value: 'idle' })

  await waitFor(() => pool.status().size === 0)
  expect(pool.status().idleReclaimed).toBe(1)
})

it('drain 拒绝新任务并等待在途请求完成', async () => {
  const pool = createPool({ maxSize: 1 })
  const active = pool.run<{ done: boolean }>('slow', { ms: 150 })
  await waitFor(() => pool.status().busy === 1)

  const drained = pool.drain('测试 drain')
  await expect(pool.acquire()).rejects.toMatchObject({ code: 'shutdown' })
  await expect(active).resolves.toMatchObject({ done: true })
  await drained

  expect(pool.status().size).toBe(0)
  expect(pool.status().shutdown).toBe(true)
})

it('shutdown 拒绝排队请求并清理全部 worker', async () => {
  const pool = createPool({ maxSize: 1 })
  const active = pool.run<{ done: boolean }>('slow', { ms: 150 })
  await waitFor(() => pool.status().busy === 1)

  const queued = pool.run('echo', { value: 'queued' })
  const closing = pool.shutdown('测试关闭')

  await expect(queued).rejects.toMatchObject({ code: 'shutdown' })
  await expect(active).resolves.toMatchObject({ done: true })
  await closing

  const status = pool.status()
  expect(status.size).toBe(0)
  expect(status.busy).toBe(0)
  expect(status.queued).toBe(0)
  expect(status.shutdown).toBe(true)
  await expect(pool.acquire()).rejects.toMatchObject({ code: 'shutdown' })
})

it('聚合状态统计创建、请求与失败次数', async () => {
  const pool = createPool({ maxSize: 2 })
  await pool.run('pid')
  await expect(pool.run('missing')).rejects.toMatchObject({ code: 'remote' })

  const status = pool.status()
  expect(status.created).toBe(1)
  expect(status.requests).toBe(2)
  expect(status.failures).toBe(1)
  expect(status.maxSize).toBe(2)
  expect(status.idle).toBe(1)
})
