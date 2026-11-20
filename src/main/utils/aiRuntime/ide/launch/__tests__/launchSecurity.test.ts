// info 启动代理安全测试：真实进程覆盖目录逃逸、环境过滤、树终止与默认兼容

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  LaunchBroker,
  type LaunchBrokerOptions,
  type LaunchProcess,
} from '../launchBrokerCore'
import { type LaunchProviderPolicy, type LaunchRequestInput } from '../launchRequestCore'
import { SubprocessSecurityError } from '../../../../subprocess/subprocessSecurityCore'

jest.setTimeout(20_000)

/** 测试用终端提供方 */
const nodeProvider: LaunchProviderPolicy = {
  id: 'node',
  kind: 'terminal',
  executable: process.execPath,
  maxArgs: 16,
  maxTimeoutMs: 60_000,
}

/** 启动子进程所需的基础环境变量 */
const ESSENTIAL_ENV_KEYS = ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE'] as const

/** 临时目录 */
let tempDir = ''
/** 允许根目录之外的目录 */
let outsideDir = ''
/** 脚本路径表 */
let scripts: { env: string; tree: string }
/** 已创建的进程 */
const spawned: LaunchProcess[] = []

/** 写入脚本并返回路径 */
function writeScript(name: string, source: string): string {
  const file = path.join(tempDir, name)
  fs.writeFileSync(file, source, 'utf8')
  return file
}

/** 创建代理 */
function createBroker(overrides: Partial<LaunchBrokerOptions> = {}): LaunchBroker {
  return new LaunchBroker({ providers: [nodeProvider], defaultCwd: tempDir, ...overrides })
}

/** 启动探针进程 */
function startProbe(
  broker: LaunchBroker,
  probe: { script: string; cwd?: string; env?: Record<string, string> },
): LaunchProcess {
  const request: LaunchRequestInput = {
    providerId: 'node',
    command: process.execPath,
    args: [probe.script],
    cwd: probe.cwd,
    env: probe.env,
  }
  const proc = broker.start(request)
  spawned.push(proc)
  return proc
}

/** 捕获同步异常 */
function captureError(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  throw new Error('expected call to throw')
}

/** 判断进程是否存活 */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** 等待条件满足 */
async function waitFor(condition: () => boolean, timeoutMs = 3000): Promise<void> {
  const startedAt = Date.now()
  while (!condition()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('等待启动安全测试条件超时')
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
  }
}

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-security-test-'))
  outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-security-outside-'))
  scripts = {
    env: writeScript(
      'env.cjs',
      'process.stdout.write(JSON.stringify(process.env))\n',
    ),
    tree: writeScript(
      'tree.cjs',
      `
const { spawn } = require('node:child_process')
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
process.stdout.write(String(child.pid) + '\\n')
setInterval(() => {}, 1000)
`,
    ),
  }
})

afterEach(async () => {
  await Promise.all(spawned.splice(0).map((proc) => proc.stop()))
})

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
  fs.rmSync(outsideDir, { recursive: true, force: true })
})

it('安全选项拒绝越出允许根目录的工作目录', () => {
  const broker = createBroker({ security: { allowedCwdRoots: [tempDir] } })
  const error = captureError(() => startProbe(broker, { script: scripts.env, cwd: outsideDir }))

  expect(error).toBeInstanceOf(SubprocessSecurityError)
  expect((error as SubprocessSecurityError).code).toBe('cwd-outside-roots')
})

it('安全选项拒绝不存在的工作目录', () => {
  const broker = createBroker({ security: { allowedCwdRoots: [tempDir] } })
  const error = captureError(() =>
    startProbe(broker, { script: scripts.env, cwd: path.join(tempDir, 'missing') }),
  )

  expect(error).toBeInstanceOf(SubprocessSecurityError)
  expect((error as SubprocessSecurityError).code).toBe('cwd-missing')
})

it('安全选项按允许列表过滤子进程环境变量', async () => {
  const broker = createBroker({
    security: { envAllowlist: ['LAUNCH_KEEP', ...ESSENTIAL_ENV_KEYS] },
  })
  const proc = startProbe(broker, {
    script: scripts.env,
    env: { LAUNCH_KEEP: 'yes', LAUNCH_DROP: 'no' },
  })

  await proc.wait()
  const env = JSON.parse(proc.stdout) as Record<string, string>
  expect(env.LAUNCH_KEEP).toBe('yes')
  expect(env.LAUNCH_DROP).toBeUndefined()
})

it('未启用安全选项时保持原有环境透传行为', async () => {
  const broker = createBroker()
  const proc = startProbe(broker, {
    script: scripts.env,
    env: { LAUNCH_DROP: 'no' },
  })

  await proc.wait()
  const env = JSON.parse(proc.stdout) as Record<string, string>
  expect(env.LAUNCH_DROP).toBe('no')
})

it('安全选项启用树终止后停止会清理子进程', async () => {
  const broker = createBroker({ security: { terminateTree: true } })
  const proc = startProbe(broker, { script: scripts.tree })

  await waitFor(() => proc.stdout.trim().length > 0)
  const childPid = Number(proc.stdout.trim())
  expect(Number.isInteger(childPid)).toBe(true)
  expect(isAlive(childPid)).toBe(true)

  await proc.stop()
  await waitFor(() => !isAlive(childPid))
  expect(isAlive(childPid)).toBe(false)
})
