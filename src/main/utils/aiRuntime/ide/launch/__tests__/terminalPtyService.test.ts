// info PTY 宿主服务测试：多会话、上限、重复 id、归属、停止、空闲回收与历史

import fs from 'node:fs'
import path from 'node:path'

import {
  createTerminalPtyService,
  type TerminalPtyService,
  type TerminalPtyServiceOptions,
  type TerminalPtyStartResult,
  type TerminalPtySessionSnapshot,
} from '../terminalPtyServiceCore'
import {
  createNodeProviderSpec,
  createTempDir,
  writeScript,
} from './helpers/terminalLaunchFixtures'
import { FakePtyBackend } from './helpers/terminalPtyFixtures'

jest.setTimeout(10_000)

// 临时目录
let tempDir = ''
// 工作目录
let workDir = ''
// 启动脚本
let script = ''
// 待清理服务
const services: TerminalPtyService[] = []

// 创建测试服务
function createService(
  backend: FakePtyBackend,
  options: Partial<TerminalPtyServiceOptions> = {},
): TerminalPtyService {
  // 新服务实例
  const service = createTerminalPtyService({
    cwd: workDir,
    specs: [
      createNodeProviderSpec({ id: 'bash', script }),
      createNodeProviderSpec({ id: 'zsh', script }),
    ],
    backend,
    ...options,
  })
  services.push(service)
  return service
}

// 要求启动成功
function requireStarted(result: TerminalPtyStartResult): TerminalPtySessionSnapshot {
  if (!result.ok) {
    throw new Error(result.message)
  }
  return result.session
}

beforeEach(() => {
  tempDir = createTempDir('terminal-pty-service-')
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
  script = writeScript(tempDir, 'session.cjs', 'setInterval(() => {}, 1000)')
})

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.cleanup()))
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('启动多个会话并跟踪提供方、归属、列表与状态', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 测试服务
  const service = createService(backend)

  const first = requireStarted(service.start({ sessionId: 'first', ownerId: 'win-1' }))
  const second = requireStarted(service.start({ sessionId: 'second', providerId: 'zsh' }))

  expect(first).toMatchObject({
    sessionId: 'first',
    ownerId: 'win-1',
    providerId: 'bash',
    status: 'running',
  })
  expect(second.providerId).toBe('zsh')
  expect(service.list().map((item) => item.sessionId)).toEqual(['first', 'second'])
  expect(service.status('first')?.ownerId).toBe('win-1')
  expect(service.status('ghost')).toBeNull()
  expect(service.start({ sessionId: 'first' })).toMatchObject({
    ok: false,
    code: 'duplicate-session',
  })
})

it('超过最大会话数时拒绝启动，停止后可继续启动', async () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 上限为 1 的服务
  const service = createService(backend, { maxSessions: 1 })

  requireStarted(service.start({ sessionId: 'one' }))
  expect(service.start({ sessionId: 'two' })).toMatchObject({
    ok: false,
    code: 'max-sessions',
  })

  expect(await service.stop('one')).toMatchObject({ ok: true })
  requireStarted(service.start({ sessionId: 'two' }))
  expect(service.list().map((item) => item.sessionId)).toEqual(['two'])
})

it('停止单个与全部会话并维护有界历史', async () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 历史上限为 1 的服务
  const service = createService(backend, { historyLimit: 1 })

  requireStarted(service.start({ sessionId: 'a' }))
  requireStarted(service.start({ sessionId: 'b' }))
  requireStarted(service.start({ sessionId: 'c' }))

  const stopped = await service.stop('a')
  expect(stopped).toMatchObject({ ok: true, session: { sessionId: 'a', status: 'exited' } })
  expect(await service.stop('ghost')).toMatchObject({ ok: false, code: 'unknown-session' })
  expect(await service.stopAll()).toBe(2)
  expect(service.list()).toHaveLength(0)
  expect(service.history()).toHaveLength(1)
  expect(service.history()[0]?.sessionId).toBe('c')
})

it('空闲超时停止会话，写入活动会刷新空闲计时', async () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 可控时钟
  let now = 1_000
  // 空闲超时服务
  const service = createService(backend, {
    idleTimeoutMs: 100,
    now: () => now,
  })
  requireStarted(service.start({ sessionId: 'idle' }))

  now = 1_080
  expect(service.write('idle', 'ping\r')).toBe(true)
  now = 1_150
  expect(await service.sweepIdle()).toBe(0)
  now = 1_190
  expect(await service.sweepIdle()).toBe(1)
  expect(service.list()).toHaveLength(0)
  expect(service.history()[0]?.sessionId).toBe('idle')
})

it('写入与尺寸调整转发到对应会话，清理会关闭全部资源', async () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 测试服务
  const service = createService(backend)

  requireStarted(service.start({ sessionId: 'a' }))
  requireStarted(service.start({ sessionId: 'b' }))
  // 第一个会话进程
  const process = backend.requireProcess(0)

  expect(service.write('a', 'ls\r')).toBe(true)
  expect(service.resize('a', 90, 30)).toBe(true)
  expect(process.written).toEqual(['ls\r'])
  expect(process.resized).toEqual([{ cols: 90, rows: 30 }])
  expect(service.write('ghost', 'x')).toBe(false)

  await service.cleanup()

  expect(service.list()).toHaveLength(0)
  expect(service.history()).toHaveLength(0)
  expect(service.start({ sessionId: 'after' })).toMatchObject({ ok: false, code: 'closed' })
})
