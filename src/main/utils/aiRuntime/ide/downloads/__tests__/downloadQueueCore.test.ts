/**
 * @jest-environment node
 */
// info 下载队列测试：使用进程内真实 HTTP 服务器覆盖成功、取消、超时、限流、续传与校验

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createDownloadQueue, type DownloadProgress } from '../downloadQueueCore'
import { startTestHttpServer, type TestHttpServer } from './helpers/httpTestServer'

/** 临时目录 */
let tempDir = ''
/** 已启动的测试服务器 */
const servers: TestHttpServer[] = []

/** 启动并登记测试服务器 */
async function serve(handler: Parameters<typeof startTestHttpServer>[0]): Promise<TestHttpServer> {
  const server = await startTestHttpServer(handler)
  servers.push(server)
  return server
}

/** 目标文件路径 */
function target(name: string): string {
  return path.join(tempDir, name)
}

/** 文件是否存在 */
function exists(filePath: string): boolean {
  return fs.existsSync(filePath)
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'download-queue-test-'))
})

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close()
  }
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('成功下载并原子落盘、上报进度与校验和', async () => {
  const body = 'hello-download-body'
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(body) })
    response.end(body)
  })
  const progress: DownloadProgress[] = []
  const queue = createDownloadQueue({ concurrency: 2, onProgress: (item) => progress.push(item) })
  const result = await queue.enqueue({
    id: 'ok',
    url: `${server.url}/file.bin`,
    destPath: target('file.bin'),
    expectedSha256: createHash('sha256').update(body).digest('hex'),
    timeoutMs: 3000,
  })
  const last = progress.at(-1)

  expect(result.bytes).toBe(body.length)
  expect(result.resumed).toBe(false)
  expect(result.sha256).toBe(createHash('sha256').update(body).digest('hex'))
  expect(fs.readFileSync(result.destPath, 'utf8')).toBe(body)
  expect(exists(`${result.destPath}.part`)).toBe(false)
  expect(last?.receivedBytes).toBe(body.length)
  expect(last?.totalBytes).toBe(body.length)
})

it('取消进行中的下载并清理分片', async () => {
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': '1000000' })
    const timer = setInterval(() => response.write(Buffer.alloc(1024)), 20)
    response.on('close', () => clearInterval(timer))
  })
  /** 标记首个进度事件 */
  let markStarted: () => void = () => undefined
  const started = new Promise<void>((resolve) => {
    markStarted = resolve
  })
  const queue = createDownloadQueue({ concurrency: 1, onProgress: () => markStarted() })
  const download = queue.enqueue({
    id: 'cancel',
    url: `${server.url}/slow.bin`,
    destPath: target('slow.bin'),
    timeoutMs: 5000,
  })
  await started

  expect(queue.cancel('cancel')).toBe(true)
  await expect(download).rejects.toMatchObject({ code: 'cancelled', id: 'cancel' })
  expect(exists(`${target('slow.bin')}.part`)).toBe(false)
  expect(exists(target('slow.bin'))).toBe(false)
  expect(queue.size).toBe(0)
})

it('超时中止下载并清理分片', async () => {
  const server = await serve(() => undefined)
  const queue = createDownloadQueue()

  await expect(
    queue.enqueue({
      id: 'timeout',
      url: `${server.url}/hang.bin`,
      destPath: target('hang.bin'),
      timeoutMs: 60,
    }),
  ).rejects.toMatchObject({ code: 'timeout', id: 'timeout' })
  expect(exists(`${target('hang.bin')}.part`)).toBe(false)
})

it('超过大小上限时中止并清理', async () => {
  const body = '0123456789'
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(body) })
    response.end(body)
  })
  const queue = createDownloadQueue()

  await expect(
    queue.enqueue({
      id: 'cap',
      url: `${server.url}/big.bin`,
      destPath: target('big.bin'),
      maxBytes: 4,
      timeoutMs: 3000,
    }),
  ).rejects.toMatchObject({ code: 'size-limit' })
  expect(exists(target('big.bin'))).toBe(false)
  expect(exists(`${target('big.bin')}.part`)).toBe(false)
})

it('服务端支持 Range 时断点续传', async () => {
  const full = 'abcdefghij'
  const server = await serve((request, response) => {
    if (request.headers.range !== 'bytes=4-') {
      response.writeHead(400)
      response.end()
      return
    }
    response.writeHead(206, {
      'content-length': Buffer.byteLength(full.slice(4)),
      'content-range': `bytes 4-9/${full.length}`,
    })
    response.end(full.slice(4))
  })
  fs.writeFileSync(`${target('resume.bin')}.part`, full.slice(0, 4))
  const queue = createDownloadQueue()
  const result = await queue.enqueue({
    id: 'resume',
    url: `${server.url}/resume.bin`,
    destPath: target('resume.bin'),
    timeoutMs: 3000,
  })

  expect(result.resumed).toBe(true)
  expect(result.bytes).toBe(full.length)
  expect(fs.readFileSync(result.destPath, 'utf8')).toBe(full)
  expect(server.requests[0]?.headers.range).toBe('bytes=4-')
  expect(exists(`${result.destPath}.part`)).toBe(false)
})

it('校验和不匹配时失败并清理落盘文件', async () => {
  const body = 'checksum-body'
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(body) })
    response.end(body)
  })
  fs.writeFileSync(`${target('checksum.bin')}.part`, 'stale')
  const queue = createDownloadQueue()

  await expect(
    queue.enqueue({
      id: 'checksum',
      url: `${server.url}/checksum.bin`,
      destPath: target('checksum.bin'),
      expectedSha256: 'deadbeef',
      timeoutMs: 3000,
    }),
  ).rejects.toMatchObject({ code: 'checksum-mismatch' })
  expect(exists(target('checksum.bin'))).toBe(false)
  expect(exists(`${target('checksum.bin')}.part`)).toBe(false)
})
