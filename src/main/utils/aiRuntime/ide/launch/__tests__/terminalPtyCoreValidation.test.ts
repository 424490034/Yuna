// info PTY 会话校验测试：目录、命令、参数、环境、安全选项与清理

import fs from 'node:fs'
import path from 'node:path'

import {
  TerminalPtyError,
  createTerminalPtySession,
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

// 要求抛出指定错误码
function expectPtyError(action: () => void, code: TerminalPtyError['code']): void {
  try {
    action()
  } catch (error) {
    expect(error).toBeInstanceOf(TerminalPtyError)
    expect((error as TerminalPtyError).code).toBe(code)
    return
  }
  throw new Error(`期望抛出 ${code} 错误`)
}

beforeEach(() => {
  tempDir = createTempDir('terminal-pty-validation-')
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
})

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('拒绝非法工作目录、命令与参数', () => {
  // 伪后端
  const backend = new FakePtyBackend()

  expectPtyError(
    () =>
      createTerminalPtySession(
        createOptions(backend, {
          command: { providerId: 'bash', executable: process.execPath, args: [], cwd: 'relative' },
        }),
      ).start(),
    'invalid-cwd',
  )
  expectPtyError(
    () =>
      createTerminalPtySession(
        createOptions(backend, {
          command: {
            providerId: 'bash',
            executable: process.execPath,
            args: [],
            cwd: path.join(tempDir, 'missing'),
          },
        }),
      ).start(),
    'invalid-cwd',
  )
  expectPtyError(
    () =>
      createTerminalPtySession(
        createOptions(backend, {
          command: { providerId: 'bash', executable: 'node', args: [], cwd: workDir },
        }),
      ).start(),
    'invalid-command',
  )
  expectPtyError(
    () =>
      createTerminalPtySession(
        createOptions(backend, {
          command: {
            providerId: 'bash',
            executable: process.execPath,
            args: ['bad\0arg'],
            cwd: workDir,
          },
        }),
      ).start(),
    'invalid-args',
  )
})

it('校验环境变量并应用安全允许列表', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 受控环境会话
  const session = createTerminalPtySession(
    createOptions(backend, {
      env: { PTY_KEEP: 'yes', PTY_DROP: 'no' },
      security: { envAllowlist: ['PTY_KEEP'] },
    }),
  )
  session.start()
  // 启动环境
  const env = backend.spawned[0]?.env ?? {}

  expect(env.PTY_KEEP).toBe('yes')
  expect(env.PTY_DROP).toBeUndefined()

  expectPtyError(
    () =>
      createTerminalPtySession(
        createOptions(backend, {
          env: { 'BAD-KEY': 'x' },
        }),
      ).start(),
    'invalid-env',
  )
  expectPtyError(
    () =>
      createTerminalPtySession(
        createOptions(backend, {
          env: { NODE_OPTIONS: '--require ./unsafe.cjs' },
        }),
      ).start(),
    'invalid-env',
  )
  expectPtyError(
    () =>
      createTerminalPtySession(
        createOptions(backend, {
          env: { PTY_VALUE: 'bad\0value' },
        }),
      ).start(),
    'invalid-env',
  )
})

it('安全选项拒绝带 Shell 元字符的参数', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 启用安全校验的会话
  const session = createTerminalPtySession(
    createOptions(backend, {
      command: {
        providerId: 'bash',
        executable: process.execPath,
        args: [';rm -rf /'],
        cwd: workDir,
      },
      security: { allowedCwdRoots: [workDir] },
    }),
  )

  expect(() => session.start()).toThrow()
})

it('清理会释放后端监听并终止运行中的会话', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 会话实例
  const session = createTerminalPtySession(createOptions(backend))
  session.start()
  // 后端进程
  const process = backend.requireProcess()
  // 清理后的输出片段
  const chunks: string[] = []

  session.onData((data) => chunks.push(data))
  session.cleanup()
  process.emitData('after-cleanup')

  expect(process.killed).toBe(true)
  expect(chunks).toEqual([])
})
