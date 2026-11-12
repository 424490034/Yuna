/**
 * GPT-SoVITS 服务启动等待测试
 * @jest-environment node
 */

import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import type { GptSovitsStartupLock } from '../gptsovitsStartupLock'

/** 子进程替身 */
interface FakeChild extends EventEmitter {
  /** 进程 PID */
  pid: number
  /** 退出码 */
  exitCode: number | null
  /** 终止信号 */
  signalCode: NodeJS.Signals | null
  /** 是否已终止 */
  killed: boolean
  /** 解除引用 */
  unref: jest.Mock
  /** 终止进程 */
  kill: jest.Mock
}

/** 创建子进程替身 */
function makeChild(): FakeChild {
  const child = new EventEmitter() as FakeChild
  child.pid = 4321
  child.exitCode = null
  child.signalCode = null
  child.killed = false
  child.unref = jest.fn()
  child.kill = jest.fn(() => {
    child.killed = true
    child.exitCode = 0
    child.emit('exit', 0)
  })
  return child
}

/** 子进程 spawn 替身 */
const spawnMock = jest.fn()

/** 当前服务端口 */
let currentPort = 9866

/** 启动锁替身状态 */
const lockState: {
  /** 当前锁 */
  lock: GptSovitsStartupLock | null
  /** PID 是否存活 */
  alive: boolean
  /** 锁是否过期 */
  stale: boolean
} = { lock: null, alive: false, stale: false }

jest.mock('node:child_process', () => ({
  spawn: spawnMock,
}))

jest.mock('../gptsovitsStartupLock', () => ({
  readGptSovitsStartupLock: () => lockState.lock,
  writeGptSovitsStartupLock: jest.fn(
    (input: { pid: number; port: number; serverScript: string }) => {
      lockState.lock = { ...input, startedAt: Date.now() }
      return true
    },
  ),
  clearGptSovitsStartupLock: jest.fn((pid: number) => {
    if (lockState.lock?.pid === pid) {
      lockState.lock = null
    }
  }),
  isProcessAlive: jest.fn(() => lockState.alive),
  isGptSovitsStartupLockStale: jest.fn(() => lockState.stale),
}))

jest.mock('../gptsovitsSettings', () => ({
  getGptSovitsSettings: () => ({
    engineDir: '',
    dataDir: '',
    downloadBase: '',
    pythonPath: '/tmp/python',
    repoPath: '/tmp/repo',
    serverScript: '/tmp/server.py',
    logPath: '/tmp/server.log',
    baseURL: 'http://127.0.0.1:9866',
    speed: 1,
    idleUnloadSec: 0,
    autoStart: true,
    autoDownload: false,
  }),
  resolveGptSovitsBaseUrl: () => 'http://127.0.0.1:9866',
  resolveGptSovitsDataDir: () => '/tmp',
  resolveGptSovitsEngineDir: () => '/tmp',
  resolveGptSovitsPort: () => currentPort,
}))

jest.mock('../gptsovitsEngine', () => ({
  gptSovitsDownloadState: { phase: 'idle' },
  inspectGptSovitsEngine: jest.fn(async () => ({
    dir: '/tmp',
    installed: true,
    version: '1.0.0',
    pythonPath: '/tmp/python',
    repoPath: '/tmp/repo',
    serverScript: '',
    incomplete: false,
  })),
  installGptSovitsEngine: jest.fn(),
}))

/** 服务模块类型 */
type ServerModule = typeof import('../gptsovitsServer')

/** 服务模块实例 */
let server: ServerModule

/** 健康探测替身 */
let fetchMock: jest.Mock

/** 原始 fetch */
const originalFetch = global.fetch

beforeEach(async () => {
  jest.resetModules()
  jest.useFakeTimers()
  spawnMock.mockReset()
  spawnMock.mockImplementation(() => makeChild() as unknown as ChildProcess)
  currentPort = 9866
  fetchMock = jest.fn()
  global.fetch = fetchMock as unknown as typeof fetch
  lockState.lock = null
  lockState.alive = false
  lockState.stale = false
  server = await import('../gptsovitsServer')
})

afterEach(() => {
  global.fetch = originalFetch
  jest.clearAllTimers()
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe('ensureGptSovitsServer 冷启动等待', () => {
  it('超过 60 秒仍继续等待，服务健康后返回 true', async () => {
    /** 服务是否健康 */
    let healthy = false
    fetchMock.mockImplementation(async () => {
      if (!healthy) {
        throw new Error('offline')
      }
      return { ok: true }
    })

    const pending = server.ensureGptSovitsServer()
    /** 是否已结算 */
    let settled = false
    void pending.then(() => {
      settled = true
    })

    await jest.advanceTimersByTimeAsync(61_000)
    expect(settled).toBe(false)
    expect(spawnMock).toHaveBeenCalledTimes(1)

    healthy = true
    await jest.advanceTimersByTimeAsync(1_000)
    await expect(pending).resolves.toBe(true)
  })

  it('15 分钟内仍继续等待慢盘冷启动', async () => {
    /** 服务是否健康 */
    let healthy = false
    fetchMock.mockImplementation(async () => {
      if (!healthy) {
        throw new Error('offline')
      }
      return { ok: true }
    })

    const pending = server.ensureGptSovitsServer()
    /** 是否已结算 */
    let settled = false
    void pending.then(() => {
      settled = true
    })

    await jest.advanceTimersByTimeAsync(15 * 60_000)
    expect(settled).toBe(false)

    healthy = true
    await jest.advanceTimersByTimeAsync(1_000)
    await expect(pending).resolves.toBe(true)
  })

  it('等待超时后复用仍存活的子进程，不重复拉起', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    const first = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(1_200_000)
    await expect(first).resolves.toBe(false)
    expect(spawnMock).toHaveBeenCalledTimes(1)

    /** 第二次探测次数 */
    let calls = 0
    fetchMock.mockImplementation(async () => {
      calls += 1
      if (calls === 1) {
        throw new Error('offline')
      }
      return { ok: true }
    })

    const second = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(1_000)
    await expect(second).resolves.toBe(true)
    expect(spawnMock).toHaveBeenCalledTimes(1)
  })

  it('信号终止子进程时立即停止等待', async () => {
    const child = makeChild()
    spawnMock.mockReturnValue(child as unknown as ChildProcess)
    fetchMock.mockRejectedValue(new Error('offline'))

    const pending = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(600)
    child.signalCode = 'SIGTERM'
    child.emit('exit', null, 'SIGTERM')
    await jest.advanceTimersByTimeAsync(600)

    await expect(pending).resolves.toBe(false)
  })

  it('spawn 失败时立即停止等待', async () => {
    const child = makeChild()
    spawnMock.mockReturnValue(child as unknown as ChildProcess)
    fetchMock.mockRejectedValue(new Error('offline'))

    const pending = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(600)
    child.emit('error', new Error('spawn ENOENT'))
    await jest.advanceTimersByTimeAsync(600)

    await expect(pending).resolves.toBe(false)
  })

  it('其它实例的启动锁存活时复用且不重复拉起', async () => {
    lockState.lock = {
      pid: 1234,
      startedAt: Date.now(),
      port: 9866,
      serverScript: '/tmp/server.py',
    }
    lockState.alive = true
    /** 服务是否健康 */
    let healthy = false
    fetchMock.mockImplementation(async () => {
      if (!healthy) {
        throw new Error('offline')
      }
      return { ok: true }
    })

    const pending = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(1_000)
    expect(spawnMock).not.toHaveBeenCalled()

    healthy = true
    await jest.advanceTimersByTimeAsync(1_000)
    await expect(pending).resolves.toBe(true)
    expect(lockState.lock).toBeNull()
  })

  it('端口不一致的启动锁视为无效并重新拉起', async () => {
    lockState.lock = {
      pid: 1234,
      startedAt: Date.now(),
      port: 9999,
      serverScript: '/tmp/server.py',
    }
    lockState.alive = true
    fetchMock
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ok: true })

    const pending = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(1_000)

    await expect(pending).resolves.toBe(true)
    expect(spawnMock).toHaveBeenCalledTimes(1)
  })

  it('服务端口变更时重启存活子进程', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ok: true })
    const first = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(1_000)
    await expect(first).resolves.toBe(true)
    /** 第一次拉起的子进程 */
    const oldChild = spawnMock.mock.results[0]?.value as FakeChild

    currentPort = 9999
    fetchMock
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ok: true })
    const second = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(1_000)

    await expect(second).resolves.toBe(true)
    expect(spawnMock).toHaveBeenCalledTimes(2)
    expect(oldChild.killed).toBe(true)
  })

  it('启动锁过期后重新拉起服务', async () => {
    lockState.lock = {
      pid: 1234,
      startedAt: Date.now() - 20 * 60_000,
      port: 9866,
      serverScript: '/tmp/server.py',
    }
    lockState.alive = true
    lockState.stale = true
    fetchMock
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ok: true })

    const pending = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(1_000)

    await expect(pending).resolves.toBe(true)
    expect(spawnMock).toHaveBeenCalledTimes(1)
    expect(lockState.lock).toBeNull()
  })

  it('shutdown 取消在途等待，后续调用可重新拉起', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    const pending = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(600)

    const shutdown = server.shutdownGptSovitsServer()
    await jest.advanceTimersByTimeAsync(600)
    await expect(pending).resolves.toBe(false)
    await shutdown

    /** 第二次探测次数 */
    let calls = 0
    fetchMock.mockImplementation(async () => {
      calls += 1
      if (calls === 1) {
        throw new Error('offline')
      }
      return { ok: true }
    })

    const next = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(1_000)
    await expect(next).resolves.toBe(true)
    expect(spawnMock).toHaveBeenCalledTimes(2)
  })

  it('shutdown 取消外部进程等待且不依赖子进程退出', async () => {
    lockState.lock = {
      pid: 1234,
      startedAt: Date.now(),
      port: 9866,
      serverScript: '/tmp/server.py',
    }
    lockState.alive = true
    fetchMock.mockRejectedValue(new Error('offline'))

    const pending = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(600)
    const shutdown = server.shutdownGptSovitsServer()
    await jest.advanceTimersByTimeAsync(600)

    await expect(pending).resolves.toBe(false)
    await shutdown
    expect(spawnMock).not.toHaveBeenCalled()
  })

  it('并发调用只拉起一个服务进程', async () => {
    /** 服务是否健康 */
    let healthy = false
    fetchMock.mockImplementation(async () => {
      if (!healthy) {
        throw new Error('offline')
      }
      return { ok: true }
    })

    const first = server.ensureGptSovitsServer()
    const second = server.ensureGptSovitsServer()
    await jest.advanceTimersByTimeAsync(500)
    healthy = true
    await jest.advanceTimersByTimeAsync(1_000)

    await expect(Promise.all([first, second])).resolves.toEqual([true, true])
    expect(spawnMock).toHaveBeenCalledTimes(1)
  })
})