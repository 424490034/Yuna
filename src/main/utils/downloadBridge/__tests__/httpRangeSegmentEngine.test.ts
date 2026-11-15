import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { HttpRangeSegmentEngine } from '../httpRangeSegmentEngine';

/** 测试服务句柄 */
interface TestServer {
  /** 基础地址 */
  baseUrl: string;
  /** 关闭服务 */
  close: () => Promise<void>;
}

/** 测试负载 */
const PAYLOAD = Buffer.from('0123456789abcdefghij');

/**
 * 创建带 Range 支持的本地服务
 * @returns 服务句柄
 */
const startServer = async (): Promise<TestServer> => {
  const server = http.createServer((request, response) => {
    const header = request.headers.range;
    if (!header) {
      response.writeHead(200, { 'content-length': PAYLOAD.length });
      response.end(PAYLOAD);
      return;
    }
    const match = /^bytes=(\d+)-(\d*)$/.exec(header);
    const start = Number(match?.[1] ?? 0);
    const end = match?.[2] ? Number(match[2]) : PAYLOAD.length - 1;
    const body = PAYLOAD.subarray(start, end + 1);
    response.writeHead(206, {
      'content-length': body.length,
      'content-range': `bytes ${start}-${end}/${PAYLOAD.length}`,
    });
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
};

/**
 * 等待任务到达指定状态
 * @param engine 分片引擎
 * @param gid 任务标识
 * @param status 目标状态
 */
const waitForStatus = async (
  engine: HttpRangeSegmentEngine,
  gid: string,
  status: string,
): Promise<void> => {
  const deadline = Date.now() + 5000;
  for (;;) {
    const snapshot = await engine.tellStatus(gid);
    if (snapshot?.status === status) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error(`等待状态超时：${status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

describe('HttpRangeSegmentEngine', () => {
  /** 临时目录 */
  let dir = '';
  /** 测试服务 */
  let server: TestServer;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-http-segment-'));
    server = await startServer();
  });

  afterEach(async () => {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('下载 206 字节范围分片', async () => {
    const engine = new HttpRangeSegmentEngine();
    const gid = await engine.addUri({
      url: `${server.baseUrl}/segment.bin`,
      dir,
      out: 'part.bin',
      headers: { range: 'bytes=4-8' },
    });
    await waitForStatus(engine, gid, 'complete');
    expect(fs.readFileSync(path.join(dir, 'part.bin')).toString()).toBe('45678');
    await engine.remove(gid);
  });

  it('服务器忽略 Range 时只写入计划长度', async () => {
    const noRangeServer = http.createServer((_request, response) => {
      response.writeHead(200, { 'content-length': PAYLOAD.length });
      response.end(PAYLOAD);
    });
    await new Promise<void>((resolve) =>
      noRangeServer.listen(0, '127.0.0.1', resolve),
    );
    const address = noRangeServer.address() as AddressInfo;
    const engine = new HttpRangeSegmentEngine();
    try {
      const gid = await engine.addUri({
        url: `http://127.0.0.1:${address.port}/segment.bin`,
        dir,
        out: 'slice.bin',
        headers: { range: 'bytes=0-3' },
      });
      await waitForStatus(engine, gid, 'complete');
      expect(fs.readFileSync(path.join(dir, 'slice.bin')).toString()).toBe(
        '0123',
      );
    } finally {
      await new Promise<void>((resolve) => { noRangeServer.closeAllConnections(); noRangeServer.close(() => resolve()); });
    }
  });

  it('移除任务时保留已下载文件', async () => {
    const engine = new HttpRangeSegmentEngine();
    const gid = await engine.addUri({
      url: `${server.baseUrl}/segment.bin`,
      dir,
      out: 'keep.bin',
      headers: { range: 'bytes=0-4' },
    });
    await waitForStatus(engine, gid, 'complete');
    await engine.remove(gid);
    expect(fs.existsSync(path.join(dir, 'keep.bin'))).toBe(true);
    expect(await engine.tellStatus(gid)).toBeNull();
  });

  it('暂停后等待恢复并可续传', async () => {
    const slowPayload = Buffer.alloc(64 * 1024, 7);
    const slowServer = http.createServer((request, response) => {
      const match = /^bytes=(\d+)-(\d*)$/.exec(
        request.headers.range ?? '',
      );
      const start = Number(match?.[1] ?? 0);
      const end = match?.[2] ? Number(match[2]) : slowPayload.length - 1;
      const body = slowPayload.subarray(start, end + 1);
      response.writeHead(206, {
        'content-length': body.length,
        'content-range': `bytes ${start}-${end}/${slowPayload.length}`,
      });
      let offset = 0;
      const timer = setInterval(() => {
        if (offset >= body.length) {
          clearInterval(timer);
          response.end();
          return;
        }
        response.write(body.subarray(offset, offset + 1024));
        offset += 1024;
      }, 5);
      response.on('close', () => clearInterval(timer));
    });
    await new Promise<void>((resolve) =>
      slowServer.listen(0, '127.0.0.1', resolve),
    );
    const address = slowServer.address() as AddressInfo;
    const engine = new HttpRangeSegmentEngine();
    try {
      const gid = await engine.addUri({
        url: `http://127.0.0.1:${address.port}/slow.bin`,
        dir,
        out: 'slow.bin',
        headers: { range: `bytes=0-${slowPayload.length - 1}` },
      });
      const deadline = Date.now() + 5000;
      for (;;) {
        const snapshot = await engine.tellStatus(gid);
        if ((snapshot?.completedLength ?? 0) > 0) {
          break;
        }
        if (Date.now() > deadline) {
          throw new Error('等待首块数据超时');
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await engine.pause(gid);
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect((await engine.tellStatus(gid))?.status).toBe('paused');
      await engine.resume(gid);
      await waitForStatus(engine, gid, 'complete');
      const written = fs.readFileSync(path.join(dir, 'slow.bin'));
      expect(written.length).toBe(slowPayload.length);
      expect(written.equals(slowPayload)).toBe(true);
      await engine.remove(gid);
    } finally {
      await new Promise<void>((resolve) => { slowServer.closeAllConnections(); slowServer.close(() => resolve()); });
    }
  });
});
