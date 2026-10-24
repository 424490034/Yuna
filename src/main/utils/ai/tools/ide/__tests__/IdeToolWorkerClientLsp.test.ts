// info IdeToolWorkerClient 内核 LSP 扩展测试：lsp-manage 请求关联、lsp-event 监听分发、NOT_READY 降级

import { IdeToolWorkerClient } from '../IdeToolWorkerClient';
import type { IdeToolWorkerClientOptions } from '../clientTypes';
import { createMockOmpWorker, type MockOmpWorker } from './helpers/mockIdeToolWorker';

/** 发起握手：等 spawn/监听器就绪后再发 ready 帧（规避 mock 时序竞态） */
async function handshake(worker: MockOmpWorker, client: IdeToolWorkerClient): Promise<void> {
  const pending = client.ensureReady();
  await new Promise((resolve) => setTimeout(resolve, 0));
  worker.emitReady();
  await pending;
}

/** 构造注入 mock spawn 的客户端 */
function makeClient(
  worker: MockOmpWorker,
  overrides: Partial<IdeToolWorkerClientOptions> = {},
): IdeToolWorkerClient {
  return new IdeToolWorkerClient({
    bunResolver: async () => 'mock-bun.exe',
    workerEntry: 'mock-worker.js',
    spawnImpl: () => worker.child,
    ...overrides,
  });
}

describe('lspManage 管理帧', () => {
  it('发送 lsp-manage 帧并按 id 关联应答', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const pending = client.lspManage('status');
    await new Promise((resolve) => setTimeout(resolve, 10));
    // info 上行帧校验：op/manageOp 正确
    const sent = worker.frames().find((frame) => (frame as { op?: string }).op === 'lsp-manage');
    expect(sent).toMatchObject({ op: 'lsp-manage', manageOp: 'status' });
    // info 模拟 worker 应答
    const sentId = (sent as { id: number }).id;
    worker.emitLspManageResult(sentId, true, { started: [] });
    await expect(pending).resolves.toEqual({ started: [] });
  });

  it('失败应答（ok=false）转为异常抛出', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const pending = client.lspManage('warmup', 'D:/w');
    await new Promise((resolve) => setTimeout(resolve, 10));
    const sent = worker.frames().find((frame) => (frame as { op?: string }).op === 'lsp-manage');
    const sentId = (sent as { id: number }).id;
    worker.emitLspManageResult(sentId, false, undefined, 'warmup 需要 cwd');
    await expect(pending).rejects.toThrow('warmup 需要 cwd');
  });

  it('warmup 帧携带 cwd', async () => {
    const { worker } = createMockOmpWorker();
    worker.autoReply = true;
    const client = makeClient(worker);
    await handshake(worker, client);
    await client.lspManage('warmup', 'D:/workspace');
    const sent = worker.frames().find((frame) => (frame as { op?: string }).op === 'lsp-manage');
    expect(sent).toMatchObject({ op: 'lsp-manage', manageOp: 'warmup', cwd: 'D:/workspace' });
  });

  it('崩溃时 pending 请求按 CRASHED 收口', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const pending = client.lspManage('status');
    await new Promise((resolve) => setTimeout(resolve, 10));
    worker.emitExit(1);
    await expect(pending).rejects.toMatchObject({ code: 'CRASHED', recoverable: true });
  });
});

describe('onLspEvent 事件分发', () => {
  it('监听器收到 deferred-diagnostics 事件并可退订', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const received: unknown[] = [];
    const unsubscribe = client.onLspEvent((frame) => {
      received.push(frame.payload);
    });
    worker.emitLspEvent('deferred-diagnostics', { path: 'a.ts', messages: ['e'] });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(received).toEqual([{ path: 'a.ts', messages: ['e'] }]);
    // info 退订后不再接收
    unsubscribe();
    worker.emitLspEvent('deferred-diagnostics', { path: 'b.ts' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(received).toHaveLength(1);
  });

  it('多监听器均收到事件', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const first: unknown[] = [];
    const second: unknown[] = [];
    client.onLspEvent((frame) => first.push(frame.event));
    client.onLspEvent((frame) => second.push(frame.event));
    worker.emitLspEvent('startup', { servers: [] });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(first).toEqual(['startup']);
    expect(second).toEqual(['startup']);
  });
});
