// info 启动代理测试：真实临时脚本覆盖退出码、参数环境目录、输出上限、超时、停止与非法请求

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  LaunchBroker,
  LaunchBrokerError,
  spawnLaunchProcess,
  type LaunchBrokerOptions,
  type LaunchProcess,
} from '../launchBrokerCore'
import {
  LaunchRequestError,
  type LaunchProviderPolicy,
  type LaunchRequestInput,
  type NormalizedLaunchRequest,
} from '../launchRequestCore'

jest.setTimeout(20_000)

/** 测试用终端提供方 */
const nodeProvider: LaunchProviderPolicy = {
  id: 'node',
  kind: 'terminal',
  executable: process.execPath,
  maxArgs: 16,
  maxTimeoutMs: 60_000,
}

/** 临时目录 */
let tempDir = ''
/** 独立工作目录 */
let workDir = ''
/** 脚本路径表 */
let scripts: { exit: string; env: string; large: string; hang: string }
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
  probe: {
    script: string
    args?: string[]
    cwd?: string
    env?: Record<string, string>
    timeoutMs?: number
  },
): LaunchProcess {
  const request: LaunchRequestInput = {
    providerId: 'node',
    command: process.execPath,
    args: [probe.script, ...(probe.args ?? [])],
    cwd: probe.cwd,
    env: probe.env,
    timeoutMs: probe.timeoutMs,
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

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-broker-test-'))
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
  scripts = {
    exit: writeScript(
      'exit.cjs',
      `
process.stdout.write('out-' + process.argv[2] + '\\n')
process.stderr.write('err-' + process.argv[2] + '\\n')
process.exitCode = Number(process.argv[3] || 0)
`,
    ),
    env: writeScript(
      'env.cjs',
      `
process.stdout.write(JSON.stringify({
  args: process.argv.slice(2),
  env: process.env.LAUNCH_PROBE ?? null,
  cwd: process.cwd(),
}))
`,
    ),
    large: writeScript(
      'large.cjs',
      `
process.stdout.write('a'.repeat(4096) + 'STDOUT_END')
process.stderr.write('b'.repeat(4096) + 'STDERR_END')
process.exitCode = 0
`,
    ),
    hang: writeScript('hang.cjs', 'setInterval(() => {}, 1000)\n'),
  }
})

afterEach(async () => {
  await Promise.all(spawned.splice(0).map((proc) => proc.stop()))
})

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('启动真实进程并以退出码 0 结束', async () => {
  const broker = createBroker()
  const proc = startProbe(broker, { script: scripts.exit, args: ['ok', '0'] })

  expect(proc.id.startsWith('launch-')).toBe(true)
  expect(proc.pid).toBeGreaterThan(0)
  expect(proc.startedAt).toBeLessThanOrEqual(Date.now())
  expect(proc.request.command).toBe(process.execPath)

  const result = await proc.wait()
  expect(result.code).toBe(0)
  expect(result.timedOut).toBe(false)
  expect(result.stopped).toBe(false)
  expect(proc.status).toBe('exited')
  expect(proc.stdout).toContain('out-ok')
  expect(proc.stderr).toContain('err-ok')
})

it('以非零退出码结束时标记失败', async () => {
  const broker = createBroker()
  const proc = startProbe(broker, { script: scripts.exit, args: ['boom', '7'] })

  const result = await proc.wait()
  expect(result.code).toBe(7)
  expect(proc.status).toBe('failed')
  expect(proc.running).toBe(false)
})

it('传递参数、环境变量与工作目录', async () => {
  const broker = createBroker()
  const proc = startProbe(broker, {
    script: scripts.env,
    args: ['alpha', 'beta'],
    cwd: workDir,
    env: { LAUNCH_PROBE: 'yes' },
  })

  await proc.wait()
  const parsed = JSON.parse(proc.stdout) as {
    args: string[]
    env: string | null
    cwd: string
  }
  expect(parsed.args).toEqual(['alpha', 'beta'])
  expect(parsed.env).toBe('yes')
  expect(fs.realpathSync(parsed.cwd)).toBe(fs.realpathSync(workDir))
})

it('限制标准输出与标准错误长度并保留尾部', async () => {
  const broker = createBroker({ maxOutputChars: 128 })
  const proc = startProbe(broker, { script: scripts.large })

  await proc.wait()
  expect(proc.stdout.length).toBeLessThanOrEqual(128)
  expect(proc.stdout.endsWith('STDOUT_END')).toBe(true)
  expect(proc.stderr.length).toBeLessThanOrEqual(128)
  expect(proc.stderr.endsWith('STDERR_END')).toBe(true)
})

it('超时后杀死进程并标记超时', async () => {
  const broker = createBroker()
  const proc = startProbe(broker, { script: scripts.hang, timeoutMs: 150 })

  const result = await proc.wait()
  expect(result.timedOut).toBe(true)
  expect(result.durationMs).toBeGreaterThanOrEqual(100)
  expect(proc.status).toBe('timed-out')
  expect(proc.running).toBe(false)
})

it('停止长时间运行的进程并标记已停止', async () => {
  const broker = createBroker()
  const proc = startProbe(broker, { script: scripts.hang })

  expect(proc.running).toBe(true)
  expect(proc.status).toBe('running')
  const result = await proc.stop()
  expect(result.stopped).toBe(true)
  expect(result.timedOut).toBe(false)
  expect(proc.status).toBe('stopped')
  expect(proc.running).toBe(false)
})

it('拒绝未校验、越权与非法参数的启动请求', () => {
  const broker = createBroker()

  expect(() => broker.start(null)).toThrow(LaunchRequestError)
  expect(() =>
    broker.start({ providerId: 'ghost', command: process.execPath }),
  ).toThrow(LaunchRequestError)
  expect(() =>
    broker.start({
      providerId: 'node',
      command: process.execPath,
      args: ['safe', 'a; rm -rf /'],
    }),
  ).toThrow(LaunchRequestError)
})

it('拒绝伪造的归一化请求', () => {
  const forged = { kind: 'terminal', command: 'node' } as unknown as NormalizedLaunchRequest
  const error = captureError(() => spawnLaunchProcess(forged, { id: 'forged' }))
  expect(error).toBeInstanceOf(LaunchBrokerError)
  expect((error as LaunchBrokerError).code).toBe('invalid-normalized-request')
})

it('拒绝不支持的提供方类型与非法进程 id', () => {
  const broker = createBroker({ supportedKinds: ['app'] })
  const request: LaunchRequestInput = { providerId: 'node', command: process.execPath }
  const unsupported = captureError(() => broker.start(request))
  expect(unsupported).toBeInstanceOf(LaunchBrokerError)
  expect((unsupported as LaunchBrokerError).code).toBe('unsupported-provider')

  const terminalBroker = createBroker()
  expect(() => terminalBroker.start(request, '   ')).toThrow(LaunchBrokerError)
})
