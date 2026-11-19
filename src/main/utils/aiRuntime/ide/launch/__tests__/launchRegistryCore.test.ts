// info 启动注册表测试：真实临时脚本覆盖归属列举、重复 id、单停/全停、退出清理与非法注册

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  LaunchRegistry,
  LaunchRegistryError,
  type LaunchRegistryOptions,
} from '../launchRegistryCore'
import { type LaunchProcess } from '../launchBrokerCore'
import {
  type LaunchProviderPolicy,
  type LaunchRequestInput,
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
/** 退出脚本路径 */
let exitScript = ''
/** 常驻脚本路径 */
let hangScript = ''
/** 当前注册表 */
let registry: LaunchRegistry

/** 注册表选项 */
function registryOptions(): LaunchRegistryOptions {
  return {
    providers: [nodeProvider],
    defaultCwd: tempDir,
    maxOutputChars: 256,
  }
}

/** 构造真实启动请求 */
function requestFor(script: string): LaunchRequestInput {
  const request: LaunchRequestInput = {
    providerId: 'node',
    command: process.execPath,
    args: [script],
  }
  return request
}

/** 启动并登记进程 */
function startProcess(id: string, owner: string, script: string): LaunchProcess {
  return registry.start({ id, owner, request: requestFor(script) })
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
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-registry-test-'))
  exitScript = path.join(tempDir, 'exit.cjs')
  hangScript = path.join(tempDir, 'hang.cjs')
  fs.writeFileSync(exitScript, "process.stdout.write('exited')\n", 'utf8')
  fs.writeFileSync(hangScript, 'setInterval(() => {}, 1000)\n', 'utf8')
})

beforeEach(() => {
  registry = new LaunchRegistry(registryOptions())
})

afterEach(async () => {
  await registry.stopAll()
})

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('按归属列举运行中的进程', () => {
  const first = startProcess('first', 'alice', hangScript)
  const second = startProcess('second', 'bob', hangScript)

  expect(registry.size).toBe(2)
  expect(registry.get('first')).toBe(first)
  expect(registry.get('second')).toBe(second)

  const all = registry.list()
  expect(all.map((item) => item.id).sort()).toEqual(['first', 'second'])
  expect(all.every((item) => item.status === 'running')).toBe(true)
  expect(all.every((item) => item.owner !== undefined)).toBe(true)

  const alice = registry.list('alice')
  expect(alice).toHaveLength(1)
  expect(alice[0]?.id).toBe('first')
  expect(alice[0]?.pid).toBe(first.pid)
  expect(alice[0]?.providerId).toBe('node')
})

it('拒绝重复的进程 id', () => {
  startProcess('dup', 'alice', hangScript)
  const error = captureError(() => startProcess('dup', 'bob', hangScript))

  expect(error).toBeInstanceOf(LaunchRegistryError)
  expect((error as LaunchRegistryError).code).toBe('duplicate-id')
  expect(registry.size).toBe(1)
  expect(registry.list('alice')).toHaveLength(1)
})

it('停止单个进程并清理注册项', async () => {
  const proc = startProcess('one', 'alice', hangScript)

  const result = await registry.stop('one')
  expect(result.stopped).toBe(true)
  expect(proc.status).toBe('stopped')
  expect(registry.size).toBe(0)
  expect(registry.list()).toEqual([])
})

it('停止全部进程并返回结果', async () => {
  startProcess('left', 'alice', hangScript)
  startProcess('right', 'bob', hangScript)

  const results = await registry.stopAll()
  expect(results).toHaveLength(2)
  expect(results.every((result) => result.stopped)).toBe(true)
  expect(registry.size).toBe(0)
})

it('进程自然退出后清理注册项', async () => {
  const proc = startProcess('done', 'alice', exitScript)

  await proc.wait()
  await Promise.resolve()
  expect(registry.size).toBe(0)
  expect(registry.list('alice')).toEqual([])
})

it('清理后允许复用同一进程 id', async () => {
  const first = startProcess('reuse', 'alice', exitScript)
  await first.wait()
  await Promise.resolve()

  const second = startProcess('reuse', 'alice', hangScript)
  expect(second.running).toBe(true)
  expect(registry.list('alice')).toHaveLength(1)
})

it('拒绝停止未知进程', async () => {
  await expect(registry.stop('missing')).rejects.toMatchObject({ code: 'unknown-process' })
})

it('拒绝缺失归属或 id 的注册', () => {
  const request = requestFor(hangScript)

  expect(() => registry.start({ id: '', owner: 'alice', request })).toThrow(LaunchRegistryError)
  expect(() => registry.start({ id: 'valid', owner: '', request })).toThrow(LaunchRegistryError)
  expect(registry.size).toBe(0)
})
