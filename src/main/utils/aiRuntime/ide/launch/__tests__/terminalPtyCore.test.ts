// info PTY 会话核心测试：注入后端覆盖生命周期、读写、尺寸与停止

import fs from 'node:fs'
import path from 'node:path'

import {
  createTerminalPtySession,
  type TerminalPtyExitInfo,
  type TerminalPtySessionOptions,
} from '../terminalPtyCore'
import { createTempDir } from './helpers/terminalLaunchFixtures'
import { FakePtyBackend } from './helpers/terminalPtyFixtures'

jest.setTimeout(10_000)

// 临时目录
let tempDir = ''
// 工作目录
let workDir = ''

// 创建会话选项
function createOptions(
  backend: FakePtyBackend,
  overrides: Partial<TerminalPtySessionOptions> = {},
): TerminalPtySessionOptions {
  return {
    sessionId: 'pty-session',
    command: {
      providerId: 'bash',
      executable: process.execPath,
      args: ['-i'],
      cwd: workDir,
    },
    backend,
    ...overrides,
  }
}

beforeEach(() => {
  tempDir = createTempDir('terminal-pty-core-')
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
})

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('启动会话后可读取状态并转发输出与退出事件', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 会话实例
  const session = createTerminalPtySession(createOptions(backend))
  // 启动快照
  const started = session.start()
  // 输出片段
  const chunks: string[] = []
  // 退出事件
  const exits: TerminalPtyExitInfo[] = []

  session.onData((data) => chunks.push(data))
  session.onExit((info) => exits.push(info))
  backend.requireProcess().emitData('hello')
  backend.requireProcess().emitExit({ exitCode: 3, signal: 2 })

  expect(started).toMatchObject({
    sessionId: 'pty-session',
    providerId: 'bash',
    pid: 4000,
    status: 'running',
    cwd: path.normalize(workDir),
  })
  expect(chunks).toEqual(['hello'])
  expect(exits).toEqual([{ exitCode: 3, signal: 2 }])
  expect(session.status()).toMatchObject({
    status: 'exited',
    exitCode: 3,
    signal: 2,
    output: 'hello',
  })
})

it('输出缓冲维持上限且写入与尺寸转发到后端', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 会话实例
  const session = createTerminalPtySession(createOptions(backend, { maxOutputChars: 8 }))
  session.start()
  // 后端进程
  const process = backend.requireProcess()

  expect(session.write('ls\r')).toBe(true)
  expect(session.resize(100, 40)).toBe(true)
  process.emitData('abcdef')
  process.emitData('ghijkl')

  expect(process.written).toEqual(['ls\r'])
  expect(process.resized).toEqual([{ cols: 100, rows: 40 }])
  expect(session.status().output).toBe('efghijkl')
  expect(session.resize(1, 0)).toBe(false)

  process.emitExit({ exitCode: 0 })
  expect(session.write('pwd\r')).toBe(false)
  expect(session.resize(80, 24)).toBe(false)
})

it('停止会话会请求终止并等待退出事件', async () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 会话实例
  const session = createTerminalPtySession(createOptions(backend))
  session.start()
  // 后端进程
  const process = backend.requireProcess()

  const stopped = await session.stop()

  expect(process.killed).toBe(true)
  expect(stopped.status).toBe('exited')
  expect(stopped.exitCode).toBe(0)
  expect(await session.stop()).toMatchObject({ status: 'exited' })
})
