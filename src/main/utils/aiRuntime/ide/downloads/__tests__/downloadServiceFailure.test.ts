/**
 * @jest-environment node
 */
// info 下载服务失败与生命周期测试：校验失败、历史边界与并发上限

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

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'download-service-failure-'))
})

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close()
  }
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('校验和不匹配时任务失败并清理落盘文件', async () => {
  const body = 'checksum-body'
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(body) })
    response.end(body)
  })
  const service = createDownloadService({ rootDir: tempDir })
  service.start({
    id: 'checksum',
    url: `${server.url}/checksum.bin`,
    destPath: 'checksum.bin',
    expectedSha256: 'deadbeef',
    timeoutMs: 3000,
  })
  const record = await service.whenSettled('checksum')

  expect(record.status).toBe('failed')
  expect(record.failure?.code).toBe('checksum-mismatch')
  expect(record.result).toBeUndefined()
  expect(fs.existsSync(path.join(tempDir, 'checksum.bin'))).toBe(false)
  expect(fs.existsSync(path.join(tempDir, 'checksum.bin.part'))).toBe(false)
  expect(service.history()[0]?.status).toBe('failed')
})

it('历史记录不超过配置上限且保留最新任务', async () => {
  const server = await serve((request, response) => {
    const body = request.url?.replace('/', '') ?? ''
    response.writeHead(200, { 'content-length': Buffer.byteLength(body) })
    response.end(body)
  })
  const service = createDownloadService({ rootDir: tempDir, historyLimit: 2 })
  for (const id of ['a', 'b', 'c']) {
    service.start({ id, url: `${server.url}/${id}`, destPath: `${id}.bin`, timeoutMs: 3000 })
    await service.whenSettled(id)
  }

  expect(service.history()).toHaveLength(2)
  expect(service.history().map((item) => item.id)).toEqual(['c', 'b'])
  expect(service.status('c')?.status).toBe('completed')
  expect(service.status('a')).toBeNull()
})

it('并发下载不超过配置上限', async () => {
  /** 当前活动请求数 */
  let active = 0
  /** 观测到的最大活动请求数 */
  let maxActive = 0
  const server = await serve((_request, response) => {
    active += 1
    maxActive = Math.max(maxActive, active)
    setTimeout(() => {
      response.writeHead(200, { 'content-length': '2' })
      response.end('ok')
      active -= 1
    }, 80)
  })
  const service = createDownloadService({ rootDir: tempDir, concurrency: 2, maxActiveTasks: 8 })
  const tasks = Array.from({ length: 4 }, (_unused, index) => {
    const id = `task-${index}`
    service.start({ id, url: `${server.url}/${id}.bin`, destPath: `${id}.bin`, timeoutMs: 3000 })
    return service.whenSettled(id)
  })
  const records = await Promise.all(tasks)

  expect(records.every((record) => record.status === 'completed')).toBe(true)
  expect(maxActive).toBe(2)
  expect(service.history()).toHaveLength(4)
})
