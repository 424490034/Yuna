// info 终端会话创建路径适配测试：桥接工厂接入与默认工厂兼容

import fs from 'node:fs'
import path from 'node:path'

import { IpcMainKey } from '../../../consts'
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
import { createTerminalSessionManager } from '../manager'
import {
  createTerminalSessionPtyBridge,
  type TerminalSessionPtyBridge,
} from '../terminalSessionPtyBridgeCore'
import {
  createTerminalSessionPtyBridgeFactory,
  defaultTerminalSessionPtyFactory,
} from '../terminalSessionPtyFactory'
import {
  FakeTerminalSessionPtyFactory,
  FakeTerminalSessionPtyHandle,
} from './helpers/terminalSessionPtyFixtures'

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

// 创建伪窗口内容
function createWebContents(): {
  contents: Electron.WebContents
  sent: Array<{ channel: string; args: unknown[] }>
} {
  // 已发送消息
  const sent: Array<{ channel: string; args: unknown[] }> = []
  // 伪窗口内容
  const contents = {
    send: (channel: string, ...args: unknown[]) => sent.push({ channel, args }),
    once: () => undefined,
    on: () => undefined,
    isDestroyed: () => false,
  } as unknown as Electron.WebContents
  return { contents, sent }
}

beforeEach(() => {
  tempDir = createTempDir('terminal-session-pty-adapter-')
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
  script = writeScript(tempDir, 'session.cjs', 'setInterval(() => {}, 1000)')
})

afterEach(async () => {
  jest.restoreAllMocks()
  await Promise.all(services.splice(0).map((service) => service.cleanup()))
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('通过桥接工厂接入现有会话创建路径并转发输入、尺寸、输出与退出', async () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 桥接实例
  const bridge = createBridge(backend)
  // 桥接工厂
  const factory = createTerminalSessionPtyBridgeFactory(bridge)
  // 会话管理器
  const manager = createTerminalSessionManager(factory)
  // 伪窗口内容
  const { contents, sent } = createWebContents()

  const snapshot = manager.create(
    { sessionId: 'managed-1', cwd: workDir, cols: 100, rows: 40, providerId: 'bash', ownerId: 'win-9' },
    contents,
  )

  expect(snapshot).toMatchObject({
    sessionId: 'managed-1',
    cwd: workDir,
    status: 'running',
  })
  expect(bridge.status('managed-1')?.ownerId).toBe('win-9')

  // 伪 PTY 进程
  const process = backend.requireProcess(0)
  process.emitData('adapter-output')
  await new Promise<void>((resolve) => setImmediate(resolve))

  expect(sent).toContainEqual({
    channel: IpcMainKey.TerminalSessionOutput,
    args: [{ sessionId: 'managed-1', data: 'adapter-output' }],
  })
  expect(manager.input({ sessionId: 'managed-1', data: 'pwd\r' })).toBe(true)
  expect(manager.resize({ sessionId: 'managed-1', cols: 88, rows: 22 })).toBe(true)
  expect(process.written).toEqual(['pwd\r'])
  expect(process.resized).toEqual([{ cols: 88, rows: 22 }])

  process.emitExit({ exitCode: 0 })
  expect(sent).toContainEqual({
    channel: IpcMainKey.TerminalSessionExit,
    args: [{ sessionId: 'managed-1', exitCode: 0, signal: undefined }],
  })
})

it('未注入工厂时默认创建路径保持原行为', () => {
  // 伪句柄
  const handle = new FakeTerminalSessionPtyHandle(7_001)
  // 默认工厂启动方法监听
  const spawn = jest
    .spyOn(defaultTerminalSessionPtyFactory, 'spawn')
    .mockReturnValue(handle)
  // 默认会话管理器
  const manager = createTerminalSessionManager()

  const snapshot = manager.create({ sessionId: 'default-1', cwd: workDir, cols: 80, rows: 24 })

  expect(spawn).toHaveBeenCalledWith({
    sessionId: 'default-1',
    cwd: workDir,
    cols: 80,
    rows: 24,
    providerId: undefined,
    ownerId: undefined,
  })
  expect(snapshot).toMatchObject({ sessionId: 'default-1', pid: 7_001, status: 'running' })
  expect(manager.input({ sessionId: 'default-1', data: 'echo hi\r' })).toBe(true)
  expect(handle.written).toEqual(['echo hi\r'])
})

it('可选工厂同样支持自定义伪工厂且关闭后移除会话', () => {
  // 伪工厂
  const factory = new FakeTerminalSessionPtyFactory()
  // 会话管理器
  const manager = createTerminalSessionManager(factory)

  manager.create({ sessionId: 'custom-1', cwd: workDir, cols: 70, rows: 20 })
  expect(factory.spawned).toEqual([
    {
      sessionId: 'custom-1',
      cwd: workDir,
      cols: 70,
      rows: 20,
      providerId: undefined,
      ownerId: undefined,
    },
  ])

  expect(manager.close('custom-1')).toBe(true)
  expect(manager.close('custom-1')).toBe(false)
})
