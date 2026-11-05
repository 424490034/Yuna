/**
 * @jest-environment node
 */
// info worker 可续传 fetch 工厂测试
// info 验证 toString 注入 worker 源码后可独立运行：重试、续传与边车清理

import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { workerResumableFetchFactory } from '../resilientDownload'

// info 测试在 ESM 风格编译下无内联 require，用 createRequire 模拟 worker 环境的 require
const nodeRequire = createRequire(__filename)

/** 测试临时目录 */
const TEST_ROOT = path.join(os.tmpdir(), 'yuan-platform-worker-fetch-test')

/** 构造字节响应 */
function bytesResponse(body: Uint8Array, init?: { headers?: Record<string, string> }): Response {
  return new Response(body.buffer as ArrayBuffer, { status: 200, headers: init?.headers })
}

/** 构造先吐半截再断流的响应 */
function erroringStreamResponse(chunks: Uint8Array[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      setTimeout(() => controller.error(new Error('network reset')), 0)
    },
  })
  return new Response(stream, { status: 200, headers: { 'content-length': '8' } })
}

/** 工厂返回的 fetch 构造器类型：resumableFetch(partDir) → fetch(input) */
type ResumableFetch = (partDir: string) => (input: string | URL) => Promise<Response>

/** 可注入的 fetch 形状（忽略 preconnect 等属性） */
type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>

/** 在模拟 eval 环境构造工厂实例（注入 __name 垫片 / require / fetch 全局） */
function buildFactoryWithEnv(globals: {
  require: (id: string) => unknown
  fetch: FetchLike
}): ResumableFetch {
  const source = workerResumableFetchFactory.toString()
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const make = new Function(
    '__name',
    'require',
    'fetch',
    `return (${source})()`,
  ) as (
    nameHelper: (fn: unknown) => unknown,
    req: (id: string) => unknown,
    fetchImpl: FetchLike,
  ) => ResumableFetch
  return make(
    (fn: unknown): unknown => fn,
    globals.require,
    globals.fetch,
  )
}

describe('workerResumableFetchFactory', () => {
  beforeEach(() => {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true })
    fs.mkdirSync(TEST_ROOT, { recursive: true })
  })

  afterAll(() => {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true })
  })

  it('源码可被 toString 注入并独立执行', () => {
    const source = workerResumableFetchFactory.toString()
    expect(source).toContain('function workerResumableFetchFactory')
    // info 工厂仅依赖 require 与全局 fetch，注入后可被 eval 环境执行
    expect(() => buildFactoryWithEnv({ require: (id: string) => nodeRequire(id), fetch: jest.fn() })).not.toThrow()
  })
  it('注入后流中断自动续传并清理边车', async () => {
    const firstHalf = new Uint8Array([1, 2, 3, 4])
    const secondHalf = new Uint8Array([5, 6, 7, 8])
    const calls: Array<string | undefined> = []
    const fetchMock = jest.fn(async (input: string | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string> | undefined
      calls.push(headers?.Range)
      if (headers?.Range) {
        return bytesResponse(secondHalf, { headers: { 'content-range': 'bytes 4-7/8' } })
      }
      return erroringStreamResponse([firstHalf])
    })
    const makeFetch = buildFactoryWithEnv({ require: (id: string) => nodeRequire(id), fetch: fetchMock })
    const fetchImpl = makeFetch(path.join(TEST_ROOT, 'parts'))

    const response = await fetchImpl('https://mirror.example.com/model.onnx')
    const text = new Uint8Array(await response.arrayBuffer())

    expect(response.status).toBe(200)
    expect(text).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))
    expect(calls).toContain('bytes=4-')
    // info 空边车目录应被清理（含目录本身）
    expect(fs.existsSync(path.join(TEST_ROOT, 'parts'))).toBe(false)
  })

  it('非 HTTP 请求透传全局 fetch', async () => {
    const spy = jest.fn().mockResolvedValue(bytesResponse(new Uint8Array([1])))
    const makeFetch = buildFactoryWithEnv({ require: (id: string) => nodeRequire(id), fetch: spy })
    const fetchImpl = makeFetch(path.join(TEST_ROOT, 'parts2'))

    await fetchImpl('file:///tmp/model.onnx')
    expect(spy).toHaveBeenCalledTimes(1)
  })
})
