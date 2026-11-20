/**
 * @jest-environment node
 */
// info 下载服务测试：启动、进度、状态、重复 id、路径越界与大小上限

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  createDownloadService,
  type DownloadServiceProgress,
} from '../downloadServiceCore'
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

/** 断言操作抛出指定错误码 */
function expectErrorCode(action: () => void, code: string): void {
  let caught: unknown
  try {
    action()
  } catch (error) {
    caught = error
  }
  expect(caught).toMatchObject({ code })
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'download-service-test-'))
})

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close()
  }
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('启动任务、上报进度并返回完成状态', async () => {
  const body = 'service-body'
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(body) })
    response.end(body)
  })
  const progress: DownloadServiceProgress[] = []
  const service = createDownloadService({
    rootDir: tempDir,
    concurrency: 2,
    onProgress: (item) => progress.push(item),
  })
  const initial = service.start({
    id: 'ok',
    url: `${server.url}/file.bin`,
    destPath: 'nested/file.bin',
    expectedSha256: createHash('sha256').update(body).digest('hex'),
    timeoutMs: 3000,
  })

  expect(['queued', 'downloading']).toContain(initial.status)
  const record = await service.whenSettled('ok')
  const expectedPath = path.join(tempDir, 'nested', 'file.bin')

  expect(record.status).toBe('completed')
  expect(record.result?.sha256).toBe(createHash('sha256').update(body).digest('hex'))
  expect(record.destPath).toBe(expectedPath)
  expect(fs.readFileSync(expectedPath, 'utf8')).toBe(body)
  expect(fs.existsSync(`${expectedPath}.part`)).toBe(false)
  expect(progress.length).toBeGreaterThan(0)
  expect(progress.at(-1)?.receivedBytes).toBe(body.length)
  expect(progress.at(-1)?.status).toBe('downloading')
  expect(service.list()).toHaveLength(0)
  expect(service.history()[0]?.id).toBe('ok')
  expect(service.status('ok')?.status).toBe('completed')
  expect(service.status('missing')).toBeNull()
})

it('拒绝重复的活动任务 id', async () => {
  const server = await serve((_request, response) => {
    setTimeout(() => {
      response.writeHead(200, { 'content-length': '2' })
      response.end('ok')
    }, 50)
  })
  const service = createDownloadService({ rootDir: tempDir })
  service.start({ id: 'dup', url: `${server.url}/a.bin`, destPath: 'a.bin', timeoutMs: 3000 })

  expectErrorCode(
    () => service.start({ id: 'dup', url: `${server.url}/b.bin`, destPath: 'b.bin' }),
    'duplicate-id',
  )
  await service.whenSettled('dup')

  expectErrorCode(
    () => service.start({ id: 'dup', url: `${server.url}/c.bin`, destPath: 'c.bin' }),
    'duplicate-id',
  )
})

it('达到活跃任务上限时拒绝新任务', async () => {
  const server = await serve((_request, response) => {
    setTimeout(() => {
      response.writeHead(200, { 'content-length': '2' })
      response.end('ok')
    }, 50)
  })
  const service = createDownloadService({ rootDir: tempDir, maxActiveTasks: 1 })
  service.start({ id: 'first', url: `${server.url}/a.bin`, destPath: 'a.bin', timeoutMs: 3000 })

  expectErrorCode(
    () => service.start({ id: 'second', url: `${server.url}/b.bin`, destPath: 'b.bin' }),
    'max-active',
  )
  service.cancel('first')
  await service.whenSettled('first')
})

it('拒绝越出目标根目录的路径', async () => {
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': '2' })
    response.end('ok')
  })
  const service = createDownloadService({ rootDir: tempDir })

  expectErrorCode(
    () => service.start({ id: 'escape', url: `${server.url}/a.bin`, destPath: '../escape.bin' }),
    'path-escape',
  )
  expectErrorCode(
    () =>
      service.start({
        id: 'absolute',
        url: `${server.url}/a.bin`,
        destPath: path.join(os.tmpdir(), 'outside-service.bin'),
      }),
    'path-escape',
  )
  expect(server.requests).toHaveLength(0)
})

it('超过服务字节上限时任务失败并清理', async () => {
  const body = '0123456789'
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(body) })
    response.end(body)
  })
  const service = createDownloadService({ rootDir: tempDir, maxBytes: 4 })
  service.start({ id: 'cap', url: `${server.url}/big.bin`, destPath: 'big.bin', timeoutMs: 3000 })
  const record = await service.whenSettled('cap')

  expect(record.status).toBe('failed')
  expect(record.failure?.code).toBe('size-limit')
  expect(fs.existsSync(path.join(tempDir, 'big.bin'))).toBe(false)
  expect(fs.existsSync(path.join(tempDir, 'big.bin.part'))).toBe(false)
})
