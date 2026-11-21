/**
 * @jest-environment node
 */
// info 下载服务取消与清理测试：真实慢速 HTTP 流验证取消、分片清理与服务关闭

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createDownloadService } from '../downloadServiceCore'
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

/** 启动持续输出数据的慢速服务器 */
async function serveSlow(): Promise<TestHttpServer> {
  return serve((_request, response) => {
    response.writeHead(200, { 'content-length': '1000000' })
    const timer = setInterval(() => response.write(Buffer.alloc(1024)), 20)
    response.on('close', () => clearInterval(timer))
  })
}

/** 等待指定任务产生首个进度事件 */
function waitForProgress(service: ReturnType<typeof createDownloadService>, id: string): Promise<void> {
  return new Promise<void>((resolve) => {
    /** 取消订阅函数 */
    let unsubscribe: () => void = () => undefined
    unsubscribe = service.subscribe((item) => {
      if (item.id === id) {
        unsubscribe()
        resolve()
      }
    })
  })
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'download-service-cancel-'))
})

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close()
  }
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('取消进行中的任务并清理分片', async () => {
  const server = await serveSlow()
  const service = createDownloadService({ rootDir: tempDir, concurrency: 1 })
  service.start({ id: 'cancel', url: `${server.url}/slow.bin`, destPath: 'slow.bin', timeoutMs: 5000 })
  await waitForProgress(service, 'cancel')

  expect(service.status('cancel')?.status).toBe('downloading')
  expect(service.cancel('cancel')).toBe(true)
  const record = await service.whenSettled('cancel')

  expect(record.status).toBe('cancelled')
  expect(record.failure?.code).toBe('cancelled')
  expect(fs.existsSync(path.join(tempDir, 'slow.bin'))).toBe(false)
  expect(fs.existsSync(path.join(tempDir, 'slow.bin.part'))).toBe(false)
  expect(service.list()).toHaveLength(0)
  expect(service.cancel('cancel')).toBe(false)
  expect(service.cancel('missing')).toBe(false)
})

it('清理时取消全部任务并释放状态', async () => {
  const server = await serveSlow()
  const service = createDownloadService({ rootDir: tempDir, concurrency: 1 })
  service.start({ id: 'running', url: `${server.url}/one.bin`, destPath: 'one.bin', timeoutMs: 5000 })
  service.start({ id: 'waiting', url: `${server.url}/two.bin`, destPath: 'two.bin', timeoutMs: 5000 })
  await waitForProgress(service, 'running')
  const running = service.whenSettled('running')
  const waiting = service.whenSettled('waiting')

  await service.cleanup()

  await expect(running).resolves.toMatchObject({ status: 'cancelled' })
  await expect(waiting).resolves.toMatchObject({ status: 'cancelled' })
  expect(service.list()).toHaveLength(0)
  expect(service.history()).toHaveLength(0)
  expect(service.status('running')).toBeNull()
  expect(fs.existsSync(path.join(tempDir, 'one.bin'))).toBe(false)
  expect(fs.existsSync(path.join(tempDir, 'one.bin.part'))).toBe(false)

  let caught: unknown
  try {
    service.start({ id: 'after', url: `${server.url}/after.bin`, destPath: 'after.bin' })
  } catch (error) {
    caught = error
  }
  expect(caught).toMatchObject({ code: 'closed' })
})
