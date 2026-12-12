/**
 * @jest-environment node
 */
// info P0-07 legacy GET 监听流关闭后自动重连：游标续传、无游标新开、退避上限、批消息、端点拒绝
// info 上游是本地真实 HTTP server，不是 mock

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { McpRemoteSpec } from '../contract';
import { HttpUpstream } from '../remoteHttp';

// info 每次 GET 连接记录到的 Last-Event-ID
interface ListenerRecord { lastEventId: string | undefined; }

// info 一条 SSE 帧的字段
interface SseFrame { id?: string; retry?: number; data?: unknown; }

// info 通知方法名
const NOTIFY = 'notifications/resources/updated';

// info 开一条事件流响应
function openStream(res: http.ServerResponse): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.flushHeaders();
}

// info 写入一条 SSE 帧
function writeFrame(res: http.ServerResponse, frame: SseFrame): void {
  if (frame.retry !== undefined) res.write(`retry: ${frame.retry}\n`);
  if (frame.id !== undefined) res.write(`id: ${frame.id}\n`);
  if (frame.data !== undefined) res.write(`data: ${JSON.stringify(frame.data)}\n`);
  res.write('\n');
}

// info 起一个只处理 GET 监听的真实 server；onConnection 决定每次连接行为
async function startListenerServer(
  onConnection: (record: ListenerRecord, res: http.ServerResponse) => void,
): Promise<{ url: string; records: ListenerRecord[]; close(): Promise<void> }> {
  const records: ListenerRecord[] = [];
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET') {
      res.writeHead(405);
      res.end();
      return;
    }
    const header = req.headers['last-event-id'];
    const record: ListenerRecord = { lastEventId: typeof header === 'string' ? header : undefined };
    records.push(record);
    onConnection(record, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}/mcp`,
    records,
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

// info 构造 legacy http spec
function legacySpec(url: string): McpRemoteSpec {
  return { transport: 'http', url, headers: {}, timeoutMs: 5000, requestIdFormat: 'number' };
}

// info 轮询等待条件成立
function waitFor(condition: () => boolean, timeoutMs = 3000): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (condition()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error('waitFor timeout'));
      }
    }, 10);
  });
}

// info 构造一条资源变更通知
function notifyMessage(uri: string): Record<string, unknown> {
  return { jsonrpc: '2.0', method: NOTIFY, params: { uri } };
}

describe('legacy GET 监听流自动重连', () => {
  // info 有事件 id：流关闭后带 Last-Event-ID 续传，后续通知继续送达
  it('有事件 id 时关闭后带 Last-Event-ID 续传', async () => {
    const server = await startListenerServer((record, res) => {
      openStream(res);
      if (record.lastEventId === undefined) {
        writeFrame(res, { id: '5', retry: 20, data: notifyMessage('a') });
        res.end();
        return;
      }
      writeFrame(res, { id: '6', retry: 20, data: notifyMessage('b') });
    });
    const upstream = new HttpUpstream(legacySpec(server.url), 'legacy');
    const uris: string[] = [];
    upstream.onNotification = (_method, params) => {
      if (params !== null && typeof params === 'object') {
        const uri = (params as { uri?: unknown }).uri;
        if (typeof uri === 'string') uris.push(uri);
      }
    };
    try {
      await upstream.connect();
      await upstream.startSSEListener();
      await waitFor(() => uris.length >= 2);
      expect(uris).toEqual(['a', 'b']);
      expect(server.records.length).toBe(2);
      expect(server.records[1].lastEventId).toBe('5');
    } finally {
      await upstream.close();
      await server.close();
    }
  });

  // info 无事件 id：重连新开监听，不带 Last-Event-ID，通知仍能送达
  it('无事件 id 时重连新开监听且不带 Last-Event-ID', async () => {
    let index = 0;
    const server = await startListenerServer((_record, res) => {
      const isFirst = index === 0;
      index += 1;
      openStream(res);
      writeFrame(res, { retry: 20, data: notifyMessage(isFirst ? 'a' : 'b') });
      if (isFirst) res.end();
    });
    const upstream = new HttpUpstream(legacySpec(server.url), 'legacy');
    const uris: string[] = [];
    upstream.onNotification = (_method, params) => {
      if (params !== null && typeof params === 'object') {
        const uri = (params as { uri?: unknown }).uri;
        if (typeof uri === 'string') uris.push(uri);
      }
    };
    try {
      await upstream.connect();
      await upstream.startSSEListener();
      await waitFor(() => uris.length >= 2);
      expect(uris).toEqual(['a', 'b']);
      expect(server.records.length).toBe(2);
      expect(server.records[1].lastEventId).toBeUndefined();
    } finally {
      await upstream.close();
      await server.close();
    }
  });

  // info 无消息连续重连达到上限后停止，不再空转
  it('无消息连续重连达到上限后停止', async () => {
    let index = 0;
    const server = await startListenerServer((_record, res) => {
      const isFirst = index === 0;
      index += 1;
      openStream(res);
      // info 首个连接先发独立 retry 帧缩短退避，再发一条数据事件把重连预算归零
      if (isFirst) {
        writeFrame(res, { retry: 20 });
        writeFrame(res, { id: '1', data: notifyMessage('a') });
      }
      res.end();
    });
    const upstream = new HttpUpstream(legacySpec(server.url), 'legacy');
    upstream.onNotification = () => undefined;
    try {
      await upstream.connect();
      await upstream.startSSEListener();
      // info 初次 1 次 + 重连预算 3 次
      await waitFor(() => server.records.length >= 4);
      const settled = server.records.length;
      await new Promise<void>((resolve) => setTimeout(resolve, 200));
      expect(server.records.length).toBe(settled);
      expect(settled).toBe(4);
    } finally {
      await upstream.close();
      await server.close();
    }
  });

  // info 一个事件内的批消息全部分发
  it('一个事件内的批消息全部分发', async () => {
    let index = 0;
    const server = await startListenerServer((_record, res) => {
      const isFirst = index === 0;
      index += 1;
      openStream(res);
      if (isFirst) {
        writeFrame(res, { retry: 20, data: [notifyMessage('a'), notifyMessage('b')] });
        res.end();
      }
    });
    const upstream = new HttpUpstream(legacySpec(server.url), 'legacy');
    const uris: string[] = [];
    upstream.onNotification = (_method, params) => {
      if (params !== null && typeof params === 'object') {
        const uri = (params as { uri?: unknown }).uri;
        if (typeof uri === 'string') uris.push(uri);
      }
    };
    try {
      await upstream.connect();
      await upstream.startSSEListener();
      await waitFor(() => uris.length >= 2);
      expect(uris).toEqual(['a', 'b']);
    } finally {
      await upstream.close();
      await server.close();
    }
  });

  // info 重连返回 404 时端点不再提供监听，彻底停止且不空转
  it('重连返回 404 时停止监听', async () => {
    let index = 0;
    const server = await startListenerServer((_record, res) => {
      const isFirst = index === 0;
      index += 1;
      if (isFirst) {
        openStream(res);
        writeFrame(res, { retry: 20, data: notifyMessage('a') });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    const upstream = new HttpUpstream(legacySpec(server.url), 'legacy');
    upstream.onNotification = () => undefined;
    try {
      await upstream.connect();
      await upstream.startSSEListener();
      await waitFor(() => server.records.length >= 2);
      const settled = server.records.length;
      await new Promise<void>((resolve) => setTimeout(resolve, 200));
      expect(server.records.length).toBe(settled);
      expect(settled).toBe(2);
    } finally {
      await upstream.close();
      await server.close();
    }
  });
});
