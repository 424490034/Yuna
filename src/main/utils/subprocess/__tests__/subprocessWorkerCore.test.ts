// info JSONL 子进程客户端测试：真实临时 worker 脚本覆盖关联、超时、取消、错误与清理

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  JsonlWorkerClient,
  WorkerClientError,
  type JsonlWorkerOptions,
} from '../subprocessWorkerCore'

/** 临时目录 */
let tempDir = ''
/** worker 脚本路径 */
let workerPath = ''
/** 已创建的客户端 */
const clients: JsonlWorkerClient[] = []

/** worker 脚本源码 */
const workerSource = `
const readline = require('node:readline')
const timers = new Map()
const rl = readline.createInterface({ input: process.stdin })
function reply(message) { process.stdout.write(JSON.stringify(message) + '\\n') }
rl.on('line', (line) => {
  let message
  try { message = JSON.parse(line) } catch { return }
  if (message.type === 'shutdown') { process.exit(0) }
  if (message.type === 'cancel') {
    const timer = timers.get(message.id)
    if (timer) { clearTimeout(timer); timers.delete(message.id) }
    return
  }
  const id = message.id
  switch (message.method) {
    case 'echo':
      reply({ id, result: { echo: message.params?.value ?? null } })
      break
    case 'sum':
      reply({ id, result: { sum: (message.params?.values ?? []).reduce((total, value) => total + value, 0) } })
      break
    case 'slow': {
      const timer = setTimeout(() => {
        timers.delete(id)
        reply({ id, result: { done: true } })
      }, message.params?.ms ?? 300)
      timers.set(id, timer)
      break
    }
    case 'boom':
      reply({ id, error: { message: 'boom', code: 'boom' } })
      break
    case 'noisyExit':
      process.stderr.write('x'.repeat(200))
      process.exit(2)
      break
    default:
      reply({ id, error: { message: 'unknown method', code: 'unknown-method' } })
  }
})
`

/** 创建并登记客户端 */
function createClient(overrides: Partial<JsonlWorkerOptions> = {}): JsonlWorkerClient {
  const client = new JsonlWorkerClient({
    command: process.execPath,
    args: [workerPath],
    requestTimeoutMs: 2000,
    ...overrides,
  })
  clients.push(client)
  return client
}

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jsonl-worker-test-'))
  workerPath = path.join(tempDir, 'worker.cjs')
  fs.writeFileSync(workerPath, workerSource)
})

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.stop()))
})

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('按请求 id 关联并发响应', async () => {
  const client = createClient()
  const [echo, sum] = await Promise.all([
    client.request<{ echo: string }>('echo', { value: 'hello' }),
    client.request<{ sum: number }>('sum', { values: [1, 2, 3] }),
  ])

  expect(echo.echo).toBe('hello')
  expect(sum.sum).toBe(6)
})

it('请求超时后拒绝且 worker 仍可使用', async () => {
  const client = createClient()

  await expect(client.request('slow', { ms: 500 }, { timeoutMs: 50 })).rejects.toMatchObject({
    code: 'timeout',
  })
  await expect(client.request('echo', { value: 'again' })).resolves.toEqual({ echo: 'again' })
})

it('取消信号拒绝请求并通知 worker', async () => {
  const client = createClient()
  const controller = new AbortController()
  setTimeout(() => controller.abort(), 40)

  await expect(
    client.request('slow', { ms: 500 }, { signal: controller.signal }),
  ).rejects.toMatchObject({ code: 'cancelled' })
  await expect(client.request('echo', { value: 'alive' })).resolves.toEqual({ echo: 'alive' })
})

it('远程错误携带错误码', async () => {
  const client = createClient()

  const error = (await client.request('boom').catch((reason: unknown) => reason)) as WorkerClientError
  expect(error).toBeInstanceOf(WorkerClientError)
  expect(error.code).toBe('remote')
  expect(error.remoteCode).toBe('boom')
})

it('进程退出拒绝等待请求并保留 stderr 尾部', async () => {
  const client = createClient({ stderrTailBytes: 32 })

  const error = (await client.request('noisyExit').catch((reason: unknown) => reason)) as WorkerClientError
  expect(error.code).toBe('exited')
  expect(error.stderrTail.length).toBeLessThanOrEqual(32)
  expect(error.stderrTail.endsWith('x')).toBe(true)
  expect(client.running).toBe(false)
  await expect(client.request('echo', { value: 'gone' })).rejects.toMatchObject({
    code: 'stopped',
  })
})

it('停止后清理进程且后续请求失败', async () => {
  const client = createClient()
  await client.request('echo', { value: 'ready' })
  expect(client.running).toBe(true)

  await client.stop()
  expect(client.running).toBe(false)
  await expect(client.request('echo', { value: 'late' })).rejects.toMatchObject({
    code: 'stopped',
  })
})
