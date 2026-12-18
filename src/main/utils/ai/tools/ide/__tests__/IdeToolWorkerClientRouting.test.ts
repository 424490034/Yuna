// info IdeToolWorkerClient 请求路由测试：id 路由、乱序应答、update 透传、超时/中止收口、会话 LRU、ping/describe

import { IdeToolWorkerClient } from '../IdeToolWorkerClient';
import { IdeToolRpcError, type IdeToolWorkerClientOptions } from '../clientTypes';
import { encodeOmpFrame } from '../protocol';
import { createMockOmpWorker, type MockOmpWorker } from './helpers/mockIdeToolWorker';

/** 轮询等待条件成立（jest 真实定时器） */
async function waitFor(check: () => boolean, timeoutMs = 500): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor 超时');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** 发起握手：等 spawn/监听器就绪后再发 ready 帧（规避 mock 时序竞态） */
async function handshake(worker: MockOmpWorker, client: IdeToolWorkerClient): Promise<void> {
  const pending = client.ensureReady();
  await new Promise((resolve) => setTimeout(resolve, 0));
  worker.emitReady();
  await pending;
}

/** 构造注入 mock spawn 的客户端（可覆盖选项） */
function makeClient(worker: MockOmpWorker, overrides: Partial<IdeToolWorkerClientOptions> = {}): IdeToolWorkerClient {
  return new IdeToolWorkerClient({
    bunResolver: async () => 'mock-bun.exe',
    workerEntry: 'mock-worker.js',
    spawnImpl: () => worker.child,
    ...overrides,
  });
}

/** 从上行帧中筛出指定 op 的帧 */
function framesOfOp(worker: MockOmpWorker, op: string): unknown[] {
  return worker.frames().filter((frame) => (frame as { op?: string }).op === op);
}

describe('IdeToolWorkerClient 请求路由', () => {
  it('请求-应答按 id 路由', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const pending = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: { path: 'a.txt' } });
    await waitFor(() => worker.writes.length > 0);
    expect(worker.frames()[0]).toMatchObject({ op: 'call', sessionKey: 's1', tool: 'read', id: 1 });
    worker.emitOk(1, { content: [{ type: 'text', text: 'hi' }] });
    await expect(pending).resolves.toEqual({ content: [{ type: 'text', text: 'hi' }] });
  });

  it('并发调用乱序应答各自正确路由', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const first = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: 1 });
    const second = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'grep', params: 2 });
    const third = client.call({ sessionKey: 's2', cwd: 'D:\\w', tool: 'glob', params: 3 });
    await waitFor(() => worker.writes.length >= 3);
    // info 乱序应答：3 → 1 → 2
    worker.emitOk(3, 'third');
    worker.emitOk(1, 'first');
    worker.emitOk(2, 'second');
    await expect(first).resolves.toBe('first');
    await expect(second).resolves.toBe('second');
    await expect(third).resolves.toBe('third');
  });

  it('update 帧透传 onUpdate 回调', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const updates: unknown[] = [];
    const pending = client.call({
      sessionKey: 's1',
      cwd: 'D:\\w',
      tool: 'grep',
      params: {},
      onUpdate: (partial) => updates.push(partial),
    });
    await waitFor(() => worker.writes.length > 0);
    worker.emitUpdate(1, { count: 1 });
    worker.emitUpdate(1, { count: 2 });
    worker.emitOk(1, 'done');
    await expect(pending).resolves.toBe('done');
    expect(updates).toEqual([{ count: 1 }, { count: 2 }]);
  });

  it('请求超时拒绝 TIMEOUT 且发送 cancel 帧', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker, { defaultCallTimeoutMs: 30 });
    await handshake(worker, client);
    const pending = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} });
    await expect(pending).rejects.toMatchObject({ code: 'TIMEOUT', recoverable: true });
    await waitFor(() => framesOfOp(worker, 'cancel').length > 0);
    expect(framesOfOp(worker, 'cancel')[0]).toMatchObject({ op: 'cancel', targetId: 1 });
  });

  it('外部中止拒绝 CANCELLED 且发送 cancel 帧', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const controller = new AbortController();
    const pending = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {}, signal: controller.signal });
    await waitFor(() => worker.writes.length > 0);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED', recoverable: false });
    expect(framesOfOp(worker, 'cancel')[0]).toMatchObject({ op: 'cancel', targetId: 1 });
    // info 迟到的应答不得引发未处理异常
    worker.emitOk(1, 'late');
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  it('已中止的信号在发起前直接拒绝', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const controller = new AbortController();
    controller.abort();
    await expect(
      client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {}, signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(worker.writes).toHaveLength(0);
  });

  it('会话超限淘汰最旧并发送 dispose', async () => {
    const { worker } = createMockOmpWorker();
    worker.autoReply = true;
    const client = makeClient(worker, { sessionLimit: 2 });
    await handshake(worker, client);
    await client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} });
    await client.call({ sessionKey: 's2', cwd: 'D:\\w', tool: 'read', params: {} });
    await client.call({ sessionKey: 's3', cwd: 'D:\\w', tool: 'read', params: {} });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const disposedKeys = framesOfOp(worker, 'dispose').map((frame) => (frame as { sessionKey: string }).sessionKey);
    expect(disposedKeys).toEqual(['s1']);
  });

  it('重复调用同一会话刷新 LRU 顺位', async () => {
    const { worker } = createMockOmpWorker();
    worker.autoReply = true;
    const client = makeClient(worker, { sessionLimit: 2 });
    await handshake(worker, client);
    await client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} });
    await client.call({ sessionKey: 's2', cwd: 'D:\\w', tool: 'read', params: {} });
    // info 再触 s1 使其保持新鲜，随后 s3 应淘汰 s2
    await client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} });
    await client.call({ sessionKey: 's3', cwd: 'D:\\w', tool: 'read', params: {} });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const disposedKeys = framesOfOp(worker, 'dispose').map((frame) => (frame as { sessionKey: string }).sessionKey);
    expect(disposedKeys).toEqual(['s2']);
  });

  it('ping 与 describe 走 RPC 并回包', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const pingPending = client.ping();
    await waitFor(() => framesOfOp(worker, 'ping').length > 0);
    worker.emitOk(1, { pong: true, bunVersion: '1.4.2' });
    await expect(pingPending).resolves.toEqual({ pong: true, bunVersion: '1.4.2' });

    const describePending = client.describe('edit', 'deepseek-chat');
    await waitFor(() => framesOfOp(worker, 'describe').length > 0);
    expect(framesOfOp(worker, 'describe')[0]).toMatchObject({ op: 'describe', tool: 'edit', model: 'deepseek-chat' });
    worker.emitOk(2, { description: 'd', parameters: {} });
    await expect(describePending).resolves.toEqual({ description: 'd', parameters: {} });
  });

  it('worker 错误帧映射为 IdeToolRpcError', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const pending = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} });
    await waitFor(() => worker.writes.length > 0);
    worker.emitError(1, 'TOOL_ERROR', '文件不存在', false);
    const error = (await pending.catch((caught: unknown) => caught)) as IdeToolRpcError;
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('TOOL_ERROR');
    expect(error.recoverable).toBe(false);
    expect(error.message).toBe('文件不存在');
  });

  it('worker 反向主机请求分发给注册处理器并按 invokeId 回包', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const results: unknown[] = [];
    const errors: Error[] = [];
    client.onHostInvoke(async (request) => {
      results.push(request);
      if (request.target === 'cua') throw new Error('engine missing');
      return { content: [] };
    });
    worker.emitLine(encodeOmpFrame({
      type: 'host-invoke',
      id: 101,
      invokeId: 'browser-1',
      sessionKey: 's1',
      target: 'builtin',
      request: 'ok',
      preferences: { relayBrowser: 'chrome', useDedicatedProfile: false },
    }));
    worker.emitLine(encodeOmpFrame({
      type: 'host-invoke',
      id: 102,
      invokeId: 'browser-2',
      sessionKey: 's1',
      target: 'cua',
      request: 'fail',
    }));
    await waitFor(() => results.length === 2);
    expect(results).toMatchObject([
      { invokeId: 'browser-1', target: 'builtin', request: 'ok' },
      { invokeId: 'browser-2', target: 'cua', request: 'fail' },
    ]);
    await waitFor(() => worker.frames().filter((frame) => (frame as { type?: string }).type === 'host-invoke-result').length === 2);
    const resultFrames = worker.frames().filter(
      (frame) => (frame as { type?: string }).type === 'host-invoke-result',
    ) as { invokeId: string; ok: boolean; result?: unknown; error?: string }[];
    expect(resultFrames[0]).toMatchObject({ invokeId: 'browser-1', ok: true, result: { content: [] } });
    expect(resultFrames[1]).toMatchObject({ invokeId: 'browser-2', ok: false, error: 'engine missing' });
    expect(errors).toHaveLength(0);
  });
});
