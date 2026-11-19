/**
 * @jest-environment node
 */
// info 下载队列并发测试：真实 HTTP 请求观测同时进行的连接数

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createDownloadQueue } from '../downloadQueueCore'
import { startTestHttpServer } from './helpers/httpTestServer'

/** 临时目录 */
let tempDir = ''

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'download-concurrency-test-'))
})

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('并发数不超过配置上限', async () => {
  /** 当前活动请求数 */
  let active = 0
  /** 观测到的最大活动请求数 */
  let maxActive = 0
  const server = await startTestHttpServer((_request, response) => {
    active += 1
    maxActive = Math.max(maxActive, active)
    setTimeout(() => {
      response.writeHead(200, { 'content-length': '2' })
      response.end('ok')
      active -= 1
    }, 80)
  })
  const queue = createDownloadQueue({ concurrency: 2 })

  try {
    const tasks = Array.from({ length: 4 }, (_unused, index) =>
      queue.enqueue({
        id: `task-${index}`,
        url: `${server.url}/file-${index}.bin`,
        destPath: path.join(tempDir, `file-${index}.bin`),
        timeoutMs: 3000,
      }),
    )
    const results = await Promise.all(tasks)

    expect(results).toHaveLength(4)
    expect(maxActive).toBeLessThanOrEqual(2)
    expect(maxActive).toBe(2)
  } finally {
    await server.close()
  }
})

it('排队中的任务可被取消且不发起请求', async () => {
  const server = await startTestHttpServer((_request, response) => {
    setTimeout(() => {
      response.writeHead(200, { 'content-length': '2' })
      response.end('ok')
    }, 80)
  })
  const queue = createDownloadQueue({ concurrency: 1 })

  try {
    const first = queue.enqueue({
      id: 'first',
      url: `${server.url}/first.bin`,
      destPath: path.join(tempDir, 'first.bin'),
      timeoutMs: 3000,
    })
    const second = queue.enqueue({
      id: 'second',
      url: `${server.url}/second.bin`,
      destPath: path.join(tempDir, 'second.bin'),
      timeoutMs: 3000,
    })
    expect(queue.cancel('second')).toBe(true)
    await expect(second).rejects.toMatchObject({ code: 'cancelled' })
    await first
    expect(server.requests).toHaveLength(1)
  } finally {
    await server.close()
  }
})
