/**
 * mcpStatusEvents SSE 端点测试
 *
 * 覆盖三个关键面：
 * - 首帧为全量快照（type=snapshot，含各 server 归一化状态）
 * - 订阅后增量状态变更被推送为 type=status 事件
 * - 客户端断开时取消订阅并结束响应（防订阅泄漏）
 */

import type { Request, Response } from 'express';

// info 以可控监听器注册表替身 McpClientRuntime 单例
const listenerRegistry = new Set<(event: unknown) => void>();
let runtimeSnapshot: Record<string, unknown> = {};

jest.mock('../../../../aiRuntime/mcp/McpClientRuntime', () => ({
  McpClientRuntime: {
    getAllRuntimeInfos: () => runtimeSnapshot,
    onStatusChanged: (listener: (event: unknown) => void) => {
      listenerRegistry.add(listener);
      return () => {
        listenerRegistry.delete(listener);
      };
    },
  },
}));

import mcpStatusEventsHandler, { buildStatusSnapshot } from '../mcpStatusEvents';

type Props = Parameters<typeof mcpStatusEventsHandler>[0];

/** 构造 SSE 伪响应（记录头与写出事件块，支持 writableEnded） */
function makeMockRes(): {
  res: Response;
  written: string[];
  headers: Record<string, string>;
} {
  const written: string[] = [];
  const headers: Record<string, string> = {};
  const res = {
    set: (key: string, value: string) => {
      headers[key] = value;
    },
    flushHeaders: () => undefined,
    write: (chunk: string) => {
      written.push(chunk);
      return true;
    },
    end: () => {
      (res as unknown as { writableEnded: boolean }).writableEnded = true;
    },
    writableEnded: false,
  } as unknown as Response;
  return { res, written, headers };
}

/** 构造伪请求（仅登记 close 监听器） */
function makeMockReq(): { req: Request; fireClose: () => void } {
  const closeListeners: Array<() => void> = [];
  const req = {
    on: (event: string, cb: () => void) => {
      if (event === 'close') {
        closeListeners.push(cb);
      }
      return req;
    },
  } as unknown as Request;
  return { req, fireClose: () => closeListeners.forEach((cb) => cb()) };
}

/** 解析 SSE 写出内容为事件对象列表 */
function parseSseEvents(written: string[]): Array<Record<string, unknown>> {
  const events: Array<Record<string, unknown>> = [];
  for (const block of written.join('').split('\n\n')) {
    const dataLine = block.split('\n').find((l) => l.startsWith('data:'));
    if (!dataLine) {
      continue;
    }
    events.push(JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>);
  }
  return events;
}

beforeEach(() => {
  listenerRegistry.clear();
  runtimeSnapshot = {};
});

describe('buildStatusSnapshot 全量快照', () => {
  it('遍历运行时映射产出归一化事件（含 toolCount/error）', () => {
    runtimeSnapshot = {
      'srv-a': { status: 'connected', toolCount: 3 },
      'srv-b': { status: 'error', toolCount: 0, error: '连接失败' },
    };
    const snapshot = buildStatusSnapshot();
    expect(snapshot.type).toBe('snapshot');
    expect(snapshot.servers).toHaveLength(2);
    const a = snapshot.servers.find((s) => s.serverId === 'srv-a');
    expect(a).toMatchObject({ state: 'connected', toolCount: 3 });
    const b = snapshot.servers.find((s) => s.serverId === 'srv-b');
    expect(b).toMatchObject({ state: 'error', error: '连接失败' });
    // info 无错误的 server 不携带 error 字段
    expect(a && 'error' in a).toBe(false);
    // info 旧运行时缺失 toolMetrics 时快照不携带该字段（旧状态兼容）
    expect(a && 'toolMetrics' in a).toBe(false);
  });

  it('运行时携带 toolMetrics 时快照原样透传指标', () => {
    const toolMetrics = {
      successCount: 2,
      failureCount: 1,
      totalCount: 3,
      lastDurationMs: 120,
      averageDurationMs: 90,
      lastError: 'boom',
      lastErrorAt: 1700000000000,
    };
    runtimeSnapshot = { 'srv-a': { status: 'connected', toolCount: 2, toolMetrics } };
    const snapshot = buildStatusSnapshot();
    const a = snapshot.servers.find((s) => s.serverId === 'srv-a');
    expect(a?.toolMetrics).toEqual(toolMetrics);
  });

  it('空运行时产出空快照', () => {
    expect(buildStatusSnapshot().servers).toEqual([]);
  });
});

describe('mcpStatusEventsHandler SSE 行为', () => {
  it('设置 SSE 头并首帧推送全量快照', async () => {
    runtimeSnapshot = { 'srv-a': { status: 'connected', toolCount: 2 } };
    const { res, written, headers } = makeMockRes();
    const { req } = makeMockReq();
    await mcpStatusEventsHandler({ requestBody: req, responseBody: res } as Props);

    expect(headers['Content-Type']).toBe('text/event-stream');
    expect(headers['Cache-Control']).toBe('no-cache');
    const events = parseSseEvents(written);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('snapshot');
    expect((events[0].servers as unknown[]).length).toBe(1);
  });

  it('首帧后经 onStatusChanged 推送增量 status 事件', async () => {
    const { res, written } = makeMockRes();
    const { req } = makeMockReq();
    await mcpStatusEventsHandler({ requestBody: req, responseBody: res } as Props);

    // info 模拟运行时发出一次状态变更
    for (const listener of listenerRegistry) {
      listener({ serverId: 'srv-a', state: 'reconnecting', toolCount: 0 });
    }

    const events = parseSseEvents(written);
    expect(events).toHaveLength(2);
    expect(events[1].type).toBe('status');
    expect(events[1]).toMatchObject({ serverId: 'srv-a', state: 'reconnecting', toolCount: 0 });
  });

  it('响应已结束时不再写入（防对已断开连接写事件）', async () => {
    const { res, written } = makeMockRes();
    const { req } = makeMockReq();
    await mcpStatusEventsHandler({ requestBody: req, responseBody: res } as Props);
    const before = written.length;

    (res as unknown as { writableEnded: boolean }).writableEnded = true;
    for (const listener of listenerRegistry) {
      listener({ serverId: 'srv-x', state: 'connected', toolCount: 1 });
    }
    expect(written.length).toBe(before);
  });

  it('客户端断开时取消订阅（后续状态变更不再写入）', async () => {
    const { res, written } = makeMockRes();
    const { req, fireClose } = makeMockReq();
    await mcpStatusEventsHandler({ requestBody: req, responseBody: res } as Props);
    expect(listenerRegistry.size).toBe(1);

    fireClose();
    // info 断开后订阅已移除
    expect(listenerRegistry.size).toBe(0);

    const before = written.length;
    // info 即便有残留监听器触发，也因 writableEnded 不再写入
    for (const listener of listenerRegistry) {
      listener({ serverId: 'srv-a', state: 'connected', toolCount: 1 });
    }
    expect(written.length).toBe(before);
  });
});
