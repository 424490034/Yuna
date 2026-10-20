// info IdeToolWorkerClient 生命周期测试：spawn 参数/最小 env、握手排队、握手超时、崩溃收口与自愈、损坏帧

import { IdeToolWorkerClient } from '../IdeToolWorkerClient';
import { IDE_TOOL_WORKER_ENV_KEYS, type IdeToolSpawnImpl, type IdeToolWorkerClientOptions } from '../clientTypes';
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

/** 构造注入 mock spawn 的客户端（可覆盖选项与 spawn 记录器） */
function makeClient(
  worker: MockOmpWorker,
  overrides: Partial<IdeToolWorkerClientOptions> = {},
  onSpawn?: IdeToolSpawnImpl,
): IdeToolWorkerClient {
  return new IdeToolWorkerClient({
    bunResolver: async () => 'mock-bun.exe',
    workerEntry: 'mock-worker.js',
    spawnImpl: onSpawn ?? (() => worker.child),
    ...overrides,
  });
}

describe('IdeToolWorkerClient 生命周期', () => {
  it('spawn 使用捆绑 bun + worker 入口 + 最小 env', async () => {
    const { worker } = createMockOmpWorker();
    let capturedArgs: string[] = [];
    let capturedEnv: NodeJS.ProcessEnv | undefined;
    const client = makeClient(worker, {}, (_command, args, options) => {
      capturedArgs = args;
      capturedEnv = options.env;
      return worker.child;
    });
    await handshake(worker, client);
    expect(capturedArgs).toEqual(['--no-env-file', 'mock-worker.js']);
    expect(capturedEnv).toBeDefined();
    // info env 键必须全部落在白名单内且含 PATH（防宿主污染变量进入子进程）
    expect(
      Object.keys(capturedEnv ?? {}).every((key) => (IDE_TOOL_WORKER_ENV_KEYS as readonly string[]).includes(key)),
    ).toBe(true);
    expect(capturedEnv?.PATH).toBeDefined();
  });

  it('ready 前发起的调用排队等待握手完成后执行', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    // info 不发 ready 直接发起调用
    const pending = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(worker.writes).toHaveLength(0);
    worker.emitReady();
    await waitFor(() => worker.writes.length > 0);
    worker.emitOk(1, { content: [] });
    await expect(pending).resolves.toEqual({ content: [] });
  });

  it('握手超时拒绝 NOT_READY 并 kill 子进程', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker, { readyTimeoutMs: 30 });
    await expect(client.ensureReady()).rejects.toMatchObject({ code: 'NOT_READY', recoverable: true });
    expect(worker.isKilled()).toBe(true);
  });

  it('崩溃拒绝全部 pending 且错误附带 stderr 尾部', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const first = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} });
    const second = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'grep', params: {} });
    await waitFor(() => worker.writes.length >= 2);
    worker.emitStderr('boom details');
    worker.emitExit(1);
    const reason = expect.objectContaining({ code: 'CRASHED', recoverable: true });
    await expect(first).rejects.toMatchObject(reason);
    await expect(second).rejects.toMatchObject(reason);
    await expect(first).rejects.toThrow(/boom details/);
    await expect(second).rejects.toThrow(/code=1/);
  });

  it('连续两次超时即回收 worker（挂死脚本无法取消时的自愈）', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker, { defaultCallTimeoutMs: 30 });
    await handshake(worker, client);
    // info 第一次超时：仅拒绝本次调用，不回收 worker
    await expect(
      client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} }),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(worker.isKilled()).toBe(false);
    // info 第二次超时：判定 worker 可能被死循环脚本挂死 → 回收进程
    await expect(
      client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} }),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(worker.isKilled()).toBe(true);
  });

  it('崩溃后下次调用自动重启（重新 spawn + 重新握手）', async () => {
    const { worker } = createMockOmpWorker();
    let spawns = 0;
    const client = makeClient(worker, {}, () => {
      spawns += 1;
      return worker.child;
    });
    await handshake(worker, client);
    const first = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} });
    await waitFor(() => worker.writes.length > 0);
    worker.emitExit(1);
    await expect(first).rejects.toMatchObject({ code: 'CRASHED' });
    // info 二次调用触发重启：等监听器就绪后再发 ready
    const second = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} });
    await new Promise((resolve) => setTimeout(resolve, 0));
    worker.emitReady();
    await waitFor(() => worker.writes.length >= 2);
    worker.emitOk(2, { ok: true });
    await expect(second).resolves.toEqual({ ok: true });
    expect(spawns).toBe(2);
  });

  it('损坏帧记录协议异常且后续应答正常路由', async () => {
    const { worker } = createMockOmpWorker();
    const logs: { level: string; message: string }[] = [];
    const client = makeClient(worker, { onLog: (level, message) => logs.push({ level, message }) });
    await handshake(worker, client);
    const pending = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} });
    await waitFor(() => worker.writes.length > 0);
    worker.emitRaw('不是JSON的垃圾行\n');
    worker.emitOk(1, { ok: 1 });
    await expect(pending).resolves.toEqual({ ok: 1 });
    expect(logs.some((entry) => entry.level === 'warn' && entry.message.includes('损坏帧'))).toBe(true);
  });

  it('disposeSession 发送 dispose 帧并等待回包', async () => {
    const { worker } = createMockOmpWorker();
    worker.autoReply = true;
    const client = makeClient(worker);
    await handshake(worker, client);
    await client.disposeSession('s1');
    const disposeFrames = worker.frames().filter((frame) => (frame as { op?: string }).op === 'dispose');
    expect(disposeFrames).toHaveLength(1);
    expect(disposeFrames[0]).toMatchObject({ op: 'dispose', sessionKey: 's1' });
  });
});
