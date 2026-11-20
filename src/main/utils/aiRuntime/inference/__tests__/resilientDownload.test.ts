/**
 * @jest-environment node
 */
// info 统一下载内核测试
// info 覆盖重试、镜像回退、断点续传、取消清理、速度估算与 transformers fetch 包装

import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  DEFAULT_RETRY_POLICY,
  DownloadAbortedError,
  createResumableFetch,
  downloadToFile,
  type RetryPolicy,
} from '../resilientDownload'

/** 快速重试策略，避免测试等待 */
const FAST_POLICY: Partial<RetryPolicy> = {
  maxAttempts: 5,
  baseDelayMs: 1,
  maxDelayMs: 2,
  idleTimeoutMs: 200,
}

/** 测试临时目录 */
const TEST_ROOT = path.join(os.tmpdir(), 'yuan-platform-resilient-download-test')

/** 构造字节响应 */
function bytesResponse(
  body: Uint8Array,
  init?: { status?: number; headers?: Record<string, string> },
): Response {
  return new Response(body.buffer as ArrayBuffer, {
    status: init?.status ?? 200,
    headers: init?.headers,
  })
}

/** 构造先吐出若干块再报错的响应 */
function erroringStreamResponse(chunks: Uint8Array[], headers?: Record<string, string>): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      setTimeout(() => controller.error(new Error('network reset')), 0)
    },
  })
  return new Response(stream, { status: 200, headers })
}

/** 构造永不结束的响应，直到取消 */
function hangingResponse(signal?: AbortSignal): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]))
      signal?.addEventListener('abort', () => {
        controller.error(new Error('aborted'))
      })
    },
  })
  return new Response(stream, { status: 200, headers: { 'content-length': '6' } })
}

describe('resilientDownload', () => {
  beforeEach(() => {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true })
    fs.mkdirSync(TEST_ROOT, { recursive: true })
  })

  afterAll(() => {
    fs.rmSync(TEST_ROOT, { recursive: true, force: true })
  })

  it('瞬时失败后自动重试并落盘', async () => {
    const dest = path.join(TEST_ROOT, 'retry.bin')
    const payload = new Uint8Array([1, 2, 3, 4])
    const fetchImpl = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(bytesResponse(payload))

    const result = await downloadToFile({
      urls: ['https://mirror.example.com/a.bin'],
      dest,
      policy: FAST_POLICY,
      fetchImpl,
    })

    expect(result.attempts).toBe(2)
    expect(new Uint8Array(fs.readFileSync(dest))).toEqual(payload)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('404 不重试并切换到下一个镜像', async () => {
    const dest = path.join(TEST_ROOT, 'mirror.bin')
    const payload = new Uint8Array([9, 8, 7])
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(bytesResponse(new Uint8Array(), { status: 404 }))
      .mockResolvedValueOnce(bytesResponse(payload))

    const result = await downloadToFile({
      urls: ['https://mirror-one.example.com/a.bin', 'https://mirror-two.example.com/a.bin'],
      dest,
      policy: FAST_POLICY,
      fetchImpl,
    })

    expect(result.url).toBe('https://mirror-two.example.com/a.bin')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(new Uint8Array(fs.readFileSync(dest))).toEqual(payload)
  })

  it('流中断后使用 Range 续传并拼接完整文件', async () => {
    const dest = path.join(TEST_ROOT, 'resume.bin')
    const firstHalf = new Uint8Array([1, 2, 3, 4])
    const secondHalf = new Uint8Array([5, 6, 7, 8])
    const fetchImpl = jest.fn((_url: string | URL, init?: RequestInit) => {
      const headers = init?.headers as Headers | undefined
      if (headers?.get('Range')) {
        return Promise.resolve(
          bytesResponse(secondHalf, {
            status: 206,
            headers: { 'content-range': 'bytes 4-7/8' },
          }),
        )
      }
      return Promise.resolve(erroringStreamResponse([firstHalf]))
    })

    const result = await downloadToFile({
      urls: ['https://mirror.example.com/resume.bin'],
      dest,
      policy: FAST_POLICY,
      fetchImpl,
    })

    expect(new Uint8Array(fs.readFileSync(dest))).toEqual(
      new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
    )
    expect(result.total).toBe(8)
    const secondInit = fetchImpl.mock.calls[1][1] as RequestInit
    expect((secondInit.headers as Headers).get('Range')).toBe('bytes=4-')
  })

  it('文件小于 minBytes 时切换镜像且不污染目标', async () => {
    const dest = path.join(TEST_ROOT, 'min.bin')
    const full = new Uint8Array([1, 2, 3, 4, 5, 6])
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(bytesResponse(new Uint8Array([1])))
      .mockResolvedValueOnce(bytesResponse(full))

    const result = await downloadToFile({
      urls: ['https://mirror-one.example.com/min.bin', 'https://mirror-two.example.com/min.bin'],
      dest,
      minBytes: 4,
      policy: FAST_POLICY,
      fetchImpl,
    })

    expect(result.url).toBe('https://mirror-two.example.com/min.bin')
    expect(new Uint8Array(fs.readFileSync(dest))).toEqual(full)
  })

  it('上报已下载量、速度与剩余时间', async () => {
    const dest = path.join(TEST_ROOT, 'progress.bin')
    // info 三段分片：第二段才能形成“已下载但未完成”的速度/剩余时间样本
    const chunks = [new Uint8Array(2), new Uint8Array(2), new Uint8Array(4)]
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(chunks[0])
        await new Promise((resolve) => setTimeout(resolve, 15))
        controller.enqueue(chunks[1])
        await new Promise((resolve) => setTimeout(resolve, 15))
        controller.enqueue(chunks[2])
        controller.close()
      },
    })
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(stream, { status: 200, headers: { 'content-length': '8' } }),
    )
    const progress: Array<{
      loaded: number
      total?: number
      percent: number
      bytesPerSecond?: number
      etaSeconds?: number
    }> = []

    await downloadToFile({
      urls: ['https://mirror.example.com/progress.bin'],
      dest,
      policy: FAST_POLICY,
      fetchImpl,
      onProgress: (item) => progress.push(item),
    })

    expect(progress.some((item) => item.loaded === 8 && item.percent === 100)).toBe(true)
    const withSpeed = progress.find((item) => item.bytesPerSecond !== undefined)
    expect(withSpeed?.bytesPerSecond).toBeGreaterThan(0)
    // info 中途样本（loaded < total）必有剩余时间估算
    const midSample = progress.find(
      (item) => item.bytesPerSecond !== undefined && item.loaded < (item.total ?? Infinity),
    )
    expect(midSample?.etaSeconds).toBeDefined()
  })

  it('外部取消时清理边车文件并抛出取消错误', async () => {
    const dest = path.join(TEST_ROOT, 'cancel.bin')
    const controller = new AbortController()
    const fetchImpl = jest.fn().mockImplementation((_url: string | URL, init?: RequestInit) =>
      Promise.resolve(hangingResponse(init?.signal ?? undefined)),
    )

    const promise = downloadToFile({
      urls: ['https://mirror.example.com/cancel.bin'],
      dest,
      policy: FAST_POLICY,
      fetchImpl,
      signal: controller.signal,
    })
    setTimeout(() => controller.abort(), 20)

    await expect(promise).rejects.toBeInstanceOf(DownloadAbortedError)
    expect(fs.existsSync(`${dest}.part`)).toBe(false)
    expect(fs.existsSync(dest)).toBe(false)
  })

  it('默认策略符合 5 次 / 60s 超时约定', () => {
    expect(DEFAULT_RETRY_POLICY.maxAttempts).toBe(5)
    expect(DEFAULT_RETRY_POLICY.idleTimeoutMs).toBe(60_000)
  })

  describe('createResumableFetch', () => {
    it('流中断后透明续传并返回完整响应', async () => {
      const partDir = path.join(TEST_ROOT, 'parts')
      const firstHalf = new Uint8Array([1, 2, 3, 4])
      const secondHalf = new Uint8Array([5, 6, 7, 8])
      const fetchImpl = jest.fn((_url: string | URL, init?: RequestInit) => {
        const headers = init?.headers as Headers | undefined
        if (headers?.get('Range')) {
          return Promise.resolve(
            bytesResponse(secondHalf, {
              status: 206,
              headers: { 'content-range': 'bytes 4-7/8' },
            }),
          )
        }
        return Promise.resolve(erroringStreamResponse([firstHalf]))
      })
      const resumableFetch = createResumableFetch({ partDir, policy: FAST_POLICY, fetchImpl })

      const response = await resumableFetch('https://mirror.example.com/model.onnx')
      const text = new Uint8Array(await response.arrayBuffer())

      expect(response.status).toBe(200)
      expect(text).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))
      const secondInit = fetchImpl.mock.calls[1][1] as RequestInit
      expect((secondInit.headers as Headers).get('Range')).toBe('bytes=4-')
      // info 空边车目录应被清理（含目录本身）
      expect(fs.existsSync(partDir)).toBe(false)
    })

    it('非 HTTP 请求直接透传', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(bytesResponse(new Uint8Array([1])))
      const resumableFetch = createResumableFetch({
        partDir: path.join(TEST_ROOT, 'parts'),
        policy: FAST_POLICY,
        fetchImpl,
      })

      await resumableFetch('file:///tmp/model.onnx')
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('跨重启续传：prefix 与新流拼接完整且无重复', async () => {
      const partDir = path.join(TEST_ROOT, 'parts-restart')
      const prefixBytes = new Uint8Array([1, 2, 3, 4])
      const restBytes = new Uint8Array([5, 6, 7, 8])
      // info 预置边车（模拟上次会话中断残留）
      fs.mkdirSync(partDir, { recursive: true })
      const partPath = path.join(partDir, `${crypto.createHash('sha256').update('https://mirror.example.com/w.onnx').digest('hex')}.part`)
      fs.writeFileSync(partPath, prefixBytes)

      const fetchImpl = jest.fn((_url: string | URL, init?: RequestInit) => {
        const headers = init?.headers as Headers | undefined
        if (headers?.get('Range')) {
          return Promise.resolve(
            bytesResponse(restBytes, {
              status: 206,
              headers: { 'content-range': 'bytes 4-7/8' },
            }),
          )
        }
        return Promise.resolve(bytesResponse(restBytes))
      })
      const resumableFetch = createResumableFetch({ partDir, policy: FAST_POLICY, fetchImpl })

      const response = await resumableFetch('https://mirror.example.com/w.onnx')
      const text = new Uint8Array(await response.arrayBuffer())

      expect(text).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))
      // info 空边车目录应被清理（含目录本身）
      expect(fs.existsSync(partDir)).toBe(false)
    })
  })
})
