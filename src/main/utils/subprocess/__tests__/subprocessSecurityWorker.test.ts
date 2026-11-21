// info 子进程安全 worker 测试：真实临时 worker 覆盖环境过滤、认证握手、消息上限、树终止与默认兼容

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  JsonlWorkerClient,
  type JsonlWorkerOptions,
} from '../subprocessWorkerCore'
import { SubprocessSecurityError } from '../subprocessSecurityCore'

jest.setTimeout(20_000)

/** worker 脚本源码 */
const SECURITY_WORKER_SOURCE = `
const readline = require('node:readline')
const { spawn } = require('node:child_process')
const secret = process.env.TEST_AUTH_SECRET || ''
let authed = secret.length === 0
const rl = readline.createInterface({ input: process.stdin })
function reply(message) { process.stdout.write(JSON.stringify(message) + '\\n') }
rl.on('line', (line) => {
  let message
  try { message = JSON.parse(line) } catch { return }
  if (message.type === 'auth') {
    if (message.token === secret) { authed = true; reply({ type: 'auth-ok' }) }
    else { reply({ type: 'auth-failed' }) }
    return
  }
  if (!authed) { reply({ type: 'auth-failed' }); return }
  if (message.type === 'shutdown') { process.exit(0) }
  if (message.type === 'cancel') { return }
  const id = message.id
  switch (message.method) {
    case 'echo':
      reply({ id, result: { echo: message.params?.value ?? null } })
      break
    case 'env':
      reply({ id, result: { env: process.env, cwd: process.cwd() } })
      break
    case 'spawnChild': {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
      reply({ id, result: { pid: child.pid } })
      break
    }
    default:
      reply({ id, error: { message: 'unknown', code: 'unknown' } })
  }
})
`

/** 启动子进程所需的基础环境变量 */
const ESSENTIAL_ENV_KEYS = ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE'] as const

/** 临时目录 */
let tempDir = ''
/** worker 脚本路径 */
let workerPath = ''
/** 已创建的客户端 */
const clients: JsonlWorkerClient[] = []

/** 构造包含基础变量的环境 */
function createEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of ESSENTIAL_ENV_KEYS) {
    const value = process.env[key]
    if (value !== undefined) {
      env[key] = value
    }
  }
  return { ...env, ...extra }
}

/** 创建并登记客户端 */
function createClient(overrides: Partial<JsonlWorkerOptions> = {}): JsonlWorkerClient {
  const client = new JsonlWorkerClient({
    command: process.execPath,
    args: [workerPath],
    env: createEnv({}),
    requestTimeoutMs: 2000,
    ...overrides,
  })
  clients.push(client)
  return client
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
      throw new Error('等待安全测试条件超时')
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
  }
}

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'subprocess-security-worker-'))
  workerPath = path.join(tempDir, 'worker.cjs')
  fs.writeFileSync(workerPath, SECURITY_WORKER_SOURCE, 'utf8')
})

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.stop()))
})

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('默认不启用安全选项时保持兼容并透传环境', async () => {
  const client = createClient({ env: createEnv({ DEFAULT_FLAG: 'on' }) })
  const result = await client.request<{ env: Record<string, string> }>('env')

  expect(result.env.DEFAULT_FLAG).toBe('on')
  await expect(client.request('echo', { value: 'still-works' })).resolves.toEqual({
    echo: 'still-works',
  })
})

it('安全选项启用时按允许列表过滤环境变量', async () => {
  const client = createClient({
    env: createEnv({ KEEP: 'yes', DROP: 'no', NODE_OPTIONS: '--inspect' }),
    security: { envAllowlist: ['KEEP', ...ESSENTIAL_ENV_KEYS] },
  })
  const result = await client.request<{ env: Record<string, string> }>('env')

  expect(result.env.KEEP).toBe('yes')
  expect(result.env.DROP).toBeUndefined()
  expect(result.env.NODE_OPTIONS).toBeUndefined()
})

it('要求认证但缺少令牌时拒绝构造客户端', () => {
  expect(
    () =>
      new JsonlWorkerClient({
        command: process.execPath,
        args: [workerPath],
        security: { requireAuth: true },
      }),
  ).toThrow(SubprocessSecurityError)
})

it('错误认证令牌导致请求失败', async () => {
  const client = createClient({
    env: createEnv({ TEST_AUTH_SECRET: 's3cret' }),
    security: { authToken: 'wrong-token' },
  })

  await expect(client.request('echo', { value: 'blocked' })).rejects.toMatchObject({
    code: 'auth',
  })
})

it('正确认证令牌完成握手后请求成功', async () => {
  const client = createClient({
    env: createEnv({ TEST_AUTH_SECRET: 's3cret' }),
    security: { authToken: 's3cret' },
  })

  await expect(client.request('echo', { value: 'authed' })).resolves.toEqual({ echo: 'authed' })
})

it('超过消息字节上限的请求被拒绝且 worker 仍可用', async () => {
  const client = createClient({ security: { maxMessageBytes: 128 } })

  await expect(client.request('echo', { value: 'x'.repeat(400) })).rejects.toMatchObject({
    code: 'security',
  })
  await expect(client.request('echo', { value: 'small' })).resolves.toEqual({ echo: 'small' })
})

it('启用树终止后停止时会清理子进程', async () => {
  const client = createClient({ security: { terminateTree: true } })
  const result = await client.request<{ pid: number }>('spawnChild')

  expect(isAlive(result.pid)).toBe(true)
  await client.stop()
  await waitFor(() => !isAlive(result.pid))
  expect(isAlive(result.pid)).toBe(false)
})
