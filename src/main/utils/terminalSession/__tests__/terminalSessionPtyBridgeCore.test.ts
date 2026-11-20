// info 终端会话 PTY 桥接测试：创建、读写、尺寸、查询、列表、退出、错误与清理

import fs from 'node:fs'
import path from 'node:path'

import {
  createTerminalPtyService,
  type TerminalPtyService,
} from '../../aiRuntime/ide/launch/terminalPtyServiceCore'
import {
  createNodeProviderSpec,
  createTempDir,
  writeScript,
} from '../../aiRuntime/ide/launch/__tests__/helpers/terminalLaunchFixtures'
import { FakePtyBackend } from '../../aiRuntime/ide/launch/__tests__/helpers/terminalPtyFixtures'
import {
  createTerminalSessionPtyBridge,
  type TerminalSessionPtyBridge,
} from '../terminalSessionPtyBridgeCore'

jest.setTimeout(10_000)

// 临时目录
let tempDir = ''
// 工作目录
let workDir = ''
// 启动脚本
let script = ''
// 待清理服务
const services: TerminalPtyService[] = []

// 创建桥接实例
function createBridge(backend: FakePtyBackend): TerminalSessionPtyBridge {
  // 底层 PTY 服务
  const service = createTerminalPtyService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script })],
    backend,
  })
  services.push(service)
  return createTerminalSessionPtyBridge(service)
}

beforeEach(() => {
  tempDir = createTempDir('terminal-session-pty-bridge-')
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
  script = writeScript(tempDir, 'session.cjs', 'setInterval(() => {}, 1000)')
})

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.cleanup()))
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('创建会话后保留归属与会话 id，并映射读写、尺寸、输出和销毁', async () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 桥接实例
  const bridge = createBridge(backend)
  // 输出事件集合
  const outputEvents: Array<{ sessionId: string; data: string }> = []
  bridge.onOutput((event) => outputEvents.push(event))

  const created = bridge.create({ sessionId: 'session-1', ownerId: 'win-1' })
  expect(created).toMatchObject({
    ok: true,
    session: {
      sessionId: 'session-1',
      ownerId: 'win-1',
      providerId: 'bash',
      status: 'running',
      cols: 120,
      rows: 30,
    },
  })

  // 伪 PTY 进程
  const process = backend.requireProcess(0)
  process.emitData('hello')

  expect(outputEvents).toEqual([{ sessionId: 'session-1', data: 'hello' }])
  expect(bridge.output('session-1')).toEqual({
    sessionId: 'session-1',
    output: 'hello',
    truncated: false,
  })
  expect(bridge.output('session-1', 3)).toEqual({
    sessionId: 'session-1',
    output: 'llo',
    truncated: true,
  })

  expect(bridge.write({ sessionId: 'session-1', data: 'ls\r' })).toBe(true)
  expect(bridge.resize({ sessionId: 'session-1', cols: 90, rows: 20 })).toBe(true)
  expect(process.written).toEqual(['ls\r'])
  expect(process.resized).toEqual([{ cols: 90, rows: 20 }])

  expect(await bridge.destroy('session-1')).toMatchObject({
    ok: true,
    session: { sessionId: 'session-1', status: 'exited' },
  })
  expect(bridge.list()).toHaveLength(0)
  expect(bridge.output('session-1')?.output).toBe('hello')
})

it('列出与查询会话，未知会话返回空，重复 id 翻译为重复会话错误', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 桥接实例
  const bridge = createBridge(backend)

  bridge.create({ sessionId: 'a', ownerId: 'win-a' })
  bridge.create({ sessionId: 'b' })

  expect(bridge.list().map((item) => item.sessionId)).toEqual(['a', 'b'])
  expect(bridge.status('a')?.ownerId).toBe('win-a')
  expect(bridge.status('missing')).toBeNull()
  expect(bridge.output('missing')).toBeNull()

  expect(bridge.create({ sessionId: 'a' })).toMatchObject({
    ok: false,
    code: 'duplicate-session',
    sessionId: 'a',
  })
  expect(bridge.write({ sessionId: 'missing', data: 'x' })).toBe(false)
  expect(bridge.resize({ sessionId: 'missing', cols: 80, rows: 24 })).toBe(false)
})

it('退出事件映射到终端会话事件并保留退出码', async () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 桥接实例
  const bridge = createBridge(backend)
  // 退出事件集合
  const exitEvents: Array<{ sessionId: string; exitCode: number; signal?: number }> = []
  bridge.onExit((event) => exitEvents.push(event))

  bridge.create({ sessionId: 'exit-1' })
  backend.requireProcess(0).emitExit({ exitCode: 7, signal: 9 })

  expect(exitEvents).toEqual([{ sessionId: 'exit-1', exitCode: 7, signal: 9 }])
  expect(bridge.status('exit-1')).toMatchObject({ status: 'exited', exitCode: 7, signal: 9 })

  expect(await bridge.destroy('missing')).toMatchObject({
    ok: false,
    code: 'session-not-found',
    sessionId: 'missing',
  })
})

it('并发上限翻译为会话上限错误，清理后拒绝新建且列表为空', async () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 底层 PTY 服务
  const service = createTerminalPtyService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script })],
    backend,
    maxSessions: 1,
  })
  services.push(service)
  // 桥接实例
  const bridge = createTerminalSessionPtyBridge(service)

  bridge.create({ sessionId: 'one' })
  expect(bridge.create({ sessionId: 'two' })).toMatchObject({
    ok: false,
    code: 'session-limit',
    sessionId: 'two',
  })

  await bridge.cleanup()

  expect(bridge.list()).toHaveLength(0)
  expect(bridge.write({ sessionId: 'one', data: 'x' })).toBe(false)
  expect(bridge.create({ sessionId: 'after' })).toMatchObject({
    ok: false,
    code: 'bridge-closed',
  })
})

it('无效工作目录翻译为目录错误', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 桥接实例
  const bridge = createBridge(backend)

  expect(bridge.create({ sessionId: 'bad-cwd', cwd: path.join(workDir, 'missing') })).toMatchObject({
    ok: false,
    code: 'invalid-cwd',
  })
})
