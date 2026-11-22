// info 终端启动服务生命周期测试：真实脚本启动、退出、状态、停止与超时

import fs from 'node:fs'
import path from 'node:path'

import { createTerminalLaunchService } from '../terminalLaunchServiceCore'
import type {
  TerminalLaunchSnapshot,
  TerminalLaunchStartResult,
  TerminalLaunchStopResult,
} from '../terminalLaunchServiceTypes'
import { createNodeProviderSpec, createTempDir, writeScript } from './helpers/terminalLaunchFixtures'

jest.setTimeout(20_000)

// 临时目录
let tempDir = ''
// 工作目录
let workDir = ''

// 要求启动成功
function requireStarted(result: TerminalLaunchStartResult): TerminalLaunchSnapshot {
  if (!result.ok) {
    throw new Error(result.message)
  }
  return result.launch
}

// 要求停止成功
function requireStopped(result: TerminalLaunchStopResult): TerminalLaunchSnapshot {
  if (!result.ok) {
    throw new Error(result.message)
  }
  return result.launch
}

// 要求快照存在
function requireSnapshot(value: TerminalLaunchSnapshot | null): TerminalLaunchSnapshot {
  if (!value) {
    throw new Error('缺少启动快照')
  }
  return value
}

beforeEach(() => {
  tempDir = createTempDir('terminal-launch-lifecycle-')
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
})

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('启动真实脚本并跟踪退出状态与输出', async () => {
  // 探针脚本
  const script = writeScript(
    tempDir,
    'exit.cjs',
    [
      "process.stdout.write(JSON.stringify({ cwd: process.cwd(), env: process.env.TERMINAL_PROBE ?? null }))",
      "process.stderr.write('probe-error\\n')",
      'process.exitCode = Number(process.argv[3] ?? 0)',
    ].join('\n'),
  )
  // 终端启动服务
  const service = createTerminalLaunchService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script })],
  })
  // 启动结果
  const started = requireStarted(
    service.start({ launchId: 'exit', env: { TERMINAL_PROBE: 'yes' } }),
  )

  expect(started.providerId).toBe('bash')
  expect(started.command).toBe(process.execPath)
  expect(started.args).toContain(script)
  // 最终快照
  const snapshot = requireSnapshot(await service.wait('exit'))
  // 脚本输出
  const parsed = JSON.parse(snapshot.stdout) as { cwd: string; env: string | null }

  expect(snapshot.status).toBe('exited')
  expect(snapshot.result?.code).toBe(0)
  expect(snapshot.running).toBe(false)
  expect(snapshot.stderr).toContain('probe-error')
  expect(fs.realpathSync(parsed.cwd)).toBe(fs.realpathSync(workDir))
  expect(parsed.env).toBe('yes')
  expect(service.status('exit')?.status).toBe('exited')
  expect(service.list().some((item) => item.id === 'exit')).toBe(true)
})

it('非零退出码标记失败状态', async () => {
  // 失败脚本
  const script = writeScript(tempDir, 'fail.cjs', 'process.exitCode = Number(process.argv[3] ?? 0)')
  // 终端启动服务
  const service = createTerminalLaunchService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script, args: ['7'] })],
  })
  requireStarted(service.start({ launchId: 'fail' }))
  // 最终快照
  const snapshot = requireSnapshot(await service.wait('fail'))

  expect(snapshot.status).toBe('failed')
  expect(snapshot.result?.code).toBe(7)
})

it('停止长时间运行的进程并返回已停止状态', async () => {
  // 挂起脚本
  const script = writeScript(tempDir, 'hang.cjs', 'setInterval(() => {}, 1000)')
  // 终端启动服务
  const service = createTerminalLaunchService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script })],
  })
  // 启动快照
  const started = requireStarted(service.start({ launchId: 'hang' }))

  expect(started.running).toBe(true)
  // 停止后的快照
  const stopped = requireStopped(await service.stop('hang'))

  expect(stopped.status).toBe('stopped')
  expect(stopped.result?.stopped).toBe(true)
  expect(stopped.result?.timedOut).toBe(false)
  expect(stopped.running).toBe(false)
})

it('超时后终止进程并标记超时状态', async () => {
  // 挂起脚本
  const script = writeScript(tempDir, 'slow.cjs', 'setInterval(() => {}, 1000)')
  // 终端启动服务
  const service = createTerminalLaunchService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script })],
  })
  requireStarted(service.start({ launchId: 'slow', timeoutMs: 150 }))
  // 最终快照
  const snapshot = requireSnapshot(await service.wait('slow'))

  expect(snapshot.status).toBe('timed-out')
  expect(snapshot.result?.timedOut).toBe(true)
  expect(snapshot.durationMs).toBeGreaterThanOrEqual(100)
})

it('清理服务会停止全部进程并清空跟踪记录', async () => {
  // 挂起脚本
  const script = writeScript(tempDir, 'cleanup.cjs', 'setInterval(() => {}, 1000)')
  // 终端启动服务
  const service = createTerminalLaunchService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script })],
  })
  requireStarted(service.start({ launchId: 'cleanup' }))

  await service.cleanup()

  expect(service.list()).toHaveLength(0)
  expect(service.status('cleanup')).toBeNull()
  expect(service.start({})).toMatchObject({ ok: false, code: 'closed' })
})
