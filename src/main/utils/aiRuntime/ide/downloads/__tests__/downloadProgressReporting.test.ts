/**
 * @jest-environment node
 */
// info 下载进度节流与取消验收：顺序单调、完成态必达、取消后不再上报残留进度

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createDownloadQueue, type DownloadProgress } from '../downloadQueueCore';
import { startTestHttpServer, type TestHttpServer } from './helpers/httpTestServer';

/** 临时目录 */
let tempDir = '';
/** 已启动的测试服务器 */
const servers: TestHttpServer[] = [];

/** 启动并登记测试服务器 */
async function serve(handler: Parameters<typeof startTestHttpServer>[0]): Promise<TestHttpServer> {
  const server = await startTestHttpServer(handler);
  servers.push(server);
  return server;
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'download-progress-test-'));
});

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close();
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

it('节流上报保持顺序单调且完成态必定到达', async () => {
  const chunk = Buffer.alloc(1024, 1);
  const chunks = 30;
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(chunk) * chunks });
    let sent = 0;
    const timer = setInterval(() => {
      if (sent >= chunks) {
        clearInterval(timer);
        response.end();
        return;
      }
      sent += 1;
      response.write(chunk);
    }, 20);
    response.on('close', () => clearInterval(timer));
  });
  const events: DownloadProgress[] = [];
  const queue = createDownloadQueue({ concurrency: 1, onProgress: (item) => events.push(item) });

  const result = await queue.enqueue({
    id: 'progress',
    url: `${server.url}/progress.bin`,
    destPath: path.join(tempDir, 'progress.bin'),
    timeoutMs: 5000,
  });

  expect(result.bytes).toBe(chunk.length * chunks);
  expect(events.length).toBeGreaterThan(0);
  for (let index = 1; index < events.length; index += 1) {
    expect(events[index].receivedBytes).toBeGreaterThanOrEqual(events[index - 1].receivedBytes);
  }
  const last = events.at(-1);
  expect(last?.receivedBytes).toBe(chunk.length * chunks);
  expect(last?.totalBytes).toBe(chunk.length * chunks);
});

it('取消后清理分片且不再上报残留进度', async () => {
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': '1000000' });
    const timer = setInterval(() => response.write(Buffer.alloc(1024)), 20);
    response.on('close', () => clearInterval(timer));
  });
  const events: DownloadProgress[] = [];
  /** 标记首个进度事件 */
  let markStarted: () => void = () => undefined;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const queue = createDownloadQueue({
    concurrency: 1,
    onProgress: (item) => {
      events.push(item);
      markStarted();
    },
  });
  const destPath = path.join(tempDir, 'cancel.bin');
  const download = queue.enqueue({
    id: 'cancel-progress',
    url: `${server.url}/slow.bin`,
    destPath,
    timeoutMs: 5000,
  });
  await started;

  expect(queue.cancel('cancel-progress')).toBe(true);
  await expect(download).rejects.toMatchObject({ code: 'cancelled' });
  const countAfterCancel = events.length;
  await new Promise((resolve) => setTimeout(resolve, 300));

  expect(events.length).toBe(countAfterCancel);
  expect(fs.existsSync(`${destPath}.part`)).toBe(false);
  expect(fs.existsSync(destPath)).toBe(false);
});
