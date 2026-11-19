// info 子进程工作池测试：并发上限、排队、请求路由、超时、崩溃重启与重复归还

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

it('按并发上限执行并排队多余请求', async () => {
  const pool = createPool({ maxSize: 2 })
  const tasks = Array.from({ length: 3 }, () => pool.run<{ done: boolean }>('slow', { ms: 250 }))

  await waitFor(() => {
    const status = pool.status()
    return status.busy === 2 && status.queued === 1 && status.size === 2
  })

  const results = await Promise.all(tasks)
  expect(results.every((result) => result.done)).toBe(true)
  await waitFor(() => pool.status().busy === 0)
  expect(pool.status().queued).toBe(0)
})

it('同一租约的并发请求按请求 id 路由响应', async () => {
  const pool = createPool({ maxSize: 1 })
  const lease = await pool.acquire()
  const [alpha, beta] = await Promise.all([
    lease.request<{ echo: string }>('echo', { value: 'alpha' }),
    lease.request<{ echo: string }>('echo', { value: 'beta' }),
  ])

  expect(alpha.echo).toBe('alpha')
  expect(beta.echo).toBe('beta')
  lease.release()
})

it('请求超时后复用存活 worker', async () => {
  const pool = createPool({ maxSize: 1 })
  const first = await pool.run<{ pid: number }>('pid')

  await expect(
    pool.run('slow', { ms: 500 }, { timeoutMs: 30 }),
  ).rejects.toMatchObject({ code: 'timeout' })

  const second = await pool.run<{ pid: number }>('pid')
  expect(second.pid).toBe(first.pid)
  expect(pool.status().crashed).toBe(0)
})

it('worker 崩溃后拒绝在途请求并自动重启', async () => {
  const pool = createPool({ maxSize: 1 })
  const first = await pool.run<{ pid: number }>('pid')

  await expect(pool.run('crash')).rejects.toMatchObject({ code: 'exited' })

  const second = await pool.run<{ pid: number }>('pid')
  expect(second.pid).not.toBe(first.pid)
  expect(pool.status().crashed).toBeGreaterThanOrEqual(1)
  await waitFor(() => pool.status().restarted >= 1)
})

it('acquire 等待超时后拒绝排队请求', async () => {
  const pool = createPool({ maxSize: 1, acquireTimeoutMs: 80 })
  const held = await pool.acquire()

  await expect(pool.acquire()).rejects.toMatchObject({ code: 'acquire-timeout' })

  held.release()
  const next = await pool.acquire()
  next.release()
})

it('重复归还是安全的且不破坏统计', async () => {
  const pool = createPool({ maxSize: 1 })
  const lease = await pool.acquire()

  lease.release()
  lease.release()
  pool.release(lease)
  pool.release(lease)

  const status = pool.status()
  expect(status.busy).toBe(0)
  expect(status.activeLeases).toBe(0)

  const again = await pool.acquire()
  again.release()
  expect(pool.status().idle).toBe(1)
})
