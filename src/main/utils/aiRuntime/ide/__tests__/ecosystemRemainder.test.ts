/**
 * 生态余项内核单测：DAP 编解码与调试会话、SSH 连接池、大文件分片
 */
import { createDapClient, createDapFrameDecoder, type DapEvent } from '../dap/dapProtocolCore';
import { createDapSession } from '../dap/dapSessionCore';
import { createSshPool, sshTargetKey } from '../ssh/sshPoolCore';
import {
  chooseChunkSize,
  createBlobProgress,
  planChunks,
  remainingChunks,
  verifyDigest,
} from '../transfer/blobChunkCore';

describe('DAP 帧解码', () => {
  /** 构造帧 */
  const frame = (payload: object): string => {
    const json = JSON.stringify(payload);
    return `Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`;
  };

  it('半帧到达不产出，补齐后产出', () => {
    const decoder = createDapFrameDecoder();
    const text = frame({ seq: 1, type: 'event', event: 'initialized' });
    expect(decoder.push(text.slice(0, 10))).toHaveLength(0);
    const messages = decoder.push(text.slice(10));
    expect(messages).toHaveLength(1);
    expect(messages[0].type).toBe('event');
  });

  it('一次投递多帧全部取出', () => {
    const decoder = createDapFrameDecoder();
    const payload = frame({ seq: 1, type: 'event', event: 'a' }) + frame({ seq: 2, type: 'event', event: 'b' });
    expect(decoder.push(payload)).toHaveLength(2);
  });

  it('长度按 UTF-8 字节计', () => {
    const decoder = createDapFrameDecoder();
    const messages = decoder.push(frame({ seq: 3, type: 'event', event: '输出', body: { text: '完成' } }));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ type: 'event', event: '输出' });
  });

  it('非法 JSON 记录错误且不阻断后续帧', () => {
    const decoder = createDapFrameDecoder();
    const bad = 'Content-Length: 5\r\n\r\n{bad}';
    const messages = decoder.push(bad + frame({ seq: 9, type: 'event', event: 'ok' }));
    expect(messages).toHaveLength(1);
    expect(decoder.errors()[0].error).toBe('invalid-json');
  });

  it('超限帧被丢弃并记录', () => {
    const decoder = createDapFrameDecoder(64);
    decoder.push(`Content-Length: 1024\r\n\r\n${'x'.repeat(1024)}`);
    expect(decoder.errors()[0].error).toBe('frame-too-large');
    expect(decoder.pendingBytes()).toBe(0);
  });
});

describe('DAP 客户端', () => {
  it('响应按 request_seq 配对', async () => {
    const client = createDapClient({ timeoutMs: 1000 });
    const pending = client.request('threads', {});
    client.handleMessage({
      seq: 10,
      type: 'response',
      request_seq: 1,
      success: true,
      command: 'threads',
      body: { threads: [{ id: 1 }] },
    });
    await expect(pending).resolves.toMatchObject({ command: 'threads' });
    expect(client.pendingCount()).toBe(0);
  });

  it('失败响应转为异常', async () => {
    const client = createDapClient({ timeoutMs: 1000 });
    const pending = client.request('stackTrace', {});
    client.handleMessage({
      seq: 11,
      type: 'response',
      request_seq: 1,
      success: false,
      command: 'stackTrace',
      message: '线程不存在',
    });
    await expect(pending).rejects.toThrow('线程不存在');
  });

  it('超时拒绝并清理在途', async () => {
    const client = createDapClient({ timeoutMs: 10 });
    await expect(client.request('threads', {})).rejects.toThrow('超时');
    expect(client.pendingCount()).toBe(0);
  });

  it('事件分发与退订', () => {
    const client = createDapClient();
    const received: DapEvent[] = [];
    const off = client.onEvent((event) => received.push(event));
    client.handleMessage({ seq: 1, type: 'event', event: 'stopped' });
    off();
    client.handleMessage({ seq: 2, type: 'event', event: 'continued' });
    expect(received).toHaveLength(1);
  });

  it('dispose 拒绝全部在途', async () => {
    const client = createDapClient({ timeoutMs: 5000 });
    const pending = client.request('threads', {});
    client.dispose('连接关闭');
    await expect(pending).rejects.toThrow('连接关闭');
  });
});

describe('调试会话', () => {
  /** 记录请求的假适配器 */
  const createRequester = () => {
    const calls: { command: string; args?: Record<string, unknown> }[] = [];
    const requester = {
      calls,
      request: async (command: string, args?: Record<string, unknown>) => {
        calls.push({ command, args });
        if (command === 'initialize') {
          return { body: { supportsConfigurationDoneRequest: true, supportsSetVariable: false } };
        }
        if (command === 'setBreakpoints') {
          const lines = (args?.lines as number[]) ?? [];
          return { body: { breakpoints: lines.map((line) => ({ line, verified: line === 2, id: line })) } };
        }
        if (command === 'threads') return { body: { threads: [{ id: 1, name: 'main' }, { id: 2 }] } };
        if (command === 'stackTrace') {
          return { body: { stackFrames: [{ id: 7, name: 'run', source: { path: '/a.ts' }, line: 3, column: 1 }] } };
        }
        return { body: {} };
      },
    };
    return requester;
  };

  it('握手后进入 active 并保留能力', async () => {
    const requester = createRequester();
    const session = createDapSession(requester, { clientId: 'yuan', adapterId: 'node' });
    expect(session.state()).toBe('inactive');
    const capabilities = await session.initialize();
    expect(session.state()).toBe('active');
    expect(capabilities.supportsConfigurationDoneRequest).toBe(true);
    const call = requester.calls[0];
    expect(call.command).toBe('initialize');
    expect(call.args?.clientID).toBe('yuan');
  });

  it('配置阶段按能力决定是否发请求', async () => {
    const requester = createRequester();
    const session = createDapSession(requester, { clientId: 'yuan', adapterId: 'node' });
    await expect(session.configurationDone()).rejects.toThrow('尚未就绪');
    await session.initialize();
    await session.configurationDone();
    expect(requester.calls.map((call) => call.command)).toContain('configurationDone');
  });

  it('断点去重排序并回写 verified', async () => {
    const session = createDapSession(createRequester(), { clientId: 'yuan', adapterId: 'node' });
    await session.initialize();
    const records = await session.setBreakpoints('/a.ts', [4, 2, 4]);
    expect(records.map((record) => record.line)).toEqual([2, 4]);
    expect(records[0].verified).toBe(true);
    expect(records[1].verified).toBe(false);
    expect(session.breakpointsFor('/a.ts')).toHaveLength(2);
  });

  it('线程与调用栈归一化', async () => {
    const session = createDapSession(createRequester(), { clientId: 'yuan', adapterId: 'node' });
    await session.initialize();
    expect(await session.threads()).toEqual([{ id: 1, name: 'main' }, { id: 2, name: '' }]);
    const frames = await session.stackTrace(1, 0, 20);
    expect(frames[0]).toMatchObject({ id: 7, name: 'run', sourcePath: '/a.ts', line: 3 });
  });

  it('终止后拒绝新请求', async () => {
    const session = createDapSession(createRequester(), { clientId: 'yuan', adapterId: 'node' });
    await session.initialize();
    await session.terminate();
    expect(session.state()).toBe('terminated');
    await expect(session.threads()).rejects.toThrow('会话已终止');
  });
});

describe('SSH 连接池', () => {
  const target = { host: '10.0.0.8', port: 22, user: 'dev' };

  it('目标键含默认端口', () => {
    expect(sshTargetKey({ host: 'h', user: 'u' })).toBe('u@h:22');
  });

  it('复用空闲连接', () => {
    const pool = createSshPool();
    const first = pool.acquire(target, 1000);
    expect(first).toBeDefined();
    pool.release(first?.connectionId, 1100);
    const second = pool.acquire(target, 1200);
    expect(second?.connectionId).toBe(first?.connectionId);
  });

  it('达到上限后拒绝新连接', () => {
    const pool = createSshPool({ maxPerTarget: 2 });
    expect(pool.acquire(target, 1)).toBeDefined();
    expect(pool.acquire(target, 2)).toBeDefined();
    expect(pool.acquire(target, 3)).toBeUndefined();
  });

  it('断链移出池并累计失败', () => {
    const pool = createSshPool();
    const lease = pool.acquire(target, 1);
    pool.markBroken(lease!.connectionId, 2);
    expect(pool.get(lease!.connectionId)).toBeUndefined();
    expect(pool.stats(sshTargetKey(target)).total).toBe(0);
    expect(pool.nextRetryDelay(sshTargetKey(target))).toBe(500);
  });

  it('重连延迟指数增长并封顶', () => {
    const pool = createSshPool({ reconnectBaseMs: 100, reconnectMaxMs: 250 });
    const lease = pool.acquire(target, 1);
    pool.markBroken(lease!.connectionId, 2);
    const key = sshTargetKey(target);
    expect(pool.nextRetryDelay(key)).toBe(100);
    const second = pool.acquire(target, 3);
    pool.markBroken(second!.connectionId, 4);
    expect(pool.nextRetryDelay(key)).toBe(200);
    const third = pool.acquire(target, 5);
    pool.markBroken(third!.connectionId, 6);
    expect(pool.nextRetryDelay(key)).toBe(250);
  });

  it('按目标读取退避：连接移出池后仍可生效', () => {
    const pool = createSshPool({ reconnectBaseMs: 100, reconnectMaxMs: 250 });
    const lease = pool.acquire(target, 1);
    pool.markBroken(lease!.connectionId, 2);
    expect(pool.nextRetryDelayForTarget(target)).toBe(100);
    const second = pool.acquire(target, 3);
    pool.markBroken(second!.connectionId, 4);
    expect(pool.nextRetryDelayForTarget(target)).toBe(200);
  });

  it('空闲超时回收，占用连接不回收', () => {
    const pool = createSshPool({ idleEvictionMs: 100, maxPerTarget: 2 });
    const busy = pool.acquire(target, 0);
    const idle = pool.acquire(target, 0);
    pool.release(idle!.connectionId, 0);
    expect(pool.evictIdle(50)).toEqual([]);
    expect(pool.evictIdle(500)).toEqual([idle!.connectionId]);
    expect(pool.get(busy!.connectionId)).toBeDefined();
  });

  it('保活刷新最近使用时间', () => {
    const pool = createSshPool({ idleEvictionMs: 100 });
    const lease = pool.acquire(target, 0);
    pool.release(lease!.connectionId, 0);
    pool.keepAlive(lease!.connectionId, 90);
    expect(pool.evictIdle(150)).toEqual([]);
  });

  it('统计按目标过滤', () => {
    const pool = createSshPool();
    pool.acquire(target, 1);
    pool.acquire({ host: 'other', user: 'dev' }, 1);
    expect(pool.stats(sshTargetKey(target)).total).toBe(1);
    expect(pool.stats().total).toBe(2);
  });
});

describe('大文件分片', () => {
  it('分片大小分档', () => {
    expect(chooseChunkSize(1024)).toBe(256 * 1024);
    expect(chooseChunkSize(10 * 1024 * 1024)).toBe(1024 * 1024);
    expect(chooseChunkSize(256 * 1024 * 1024)).toBe(4 * 1024 * 1024);
    expect(chooseChunkSize(4 * 1024 * 1024 * 1024)).toBe(8 * 1024 * 1024);
  });

  it('分片覆盖完整且不重叠', () => {
    const chunks = planChunks(1000, 256 * 1024);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ index: 0, offset: 0, length: 1000 });
    const multi = planChunks(600 * 1024, 256 * 1024);
    expect(multi.map((chunk) => chunk.length)).toEqual([256 * 1024, 256 * 1024, 88 * 1024]);
    expect(multi.reduce((sum, chunk) => sum + chunk.length, 0)).toBe(600 * 1024);
  });

  it('空文件不产生分片；非法输入抛错', () => {
    expect(planChunks(0)).toEqual([]);
    expect(() => planChunks(-1)).toThrow('非负整数');
  });

  it('由已收分片推导剩余', () => {
    const chunks = planChunks(600 * 1024, 256 * 1024);
    expect(remainingChunks(chunks, [0, 2]).map((chunk) => chunk.index)).toEqual([1]);
  });

  it('并发窗口限制与完成判定', () => {
    const chunks = planChunks(600 * 1024, 256 * 1024);
    const progress = createBlobProgress(chunks, 2);
    const first = progress.nextBatch();
    expect(first).toHaveLength(2);
    expect(progress.nextBatch()).toHaveLength(1);
    expect(progress.nextBatch()).toHaveLength(0);
    progress.markDone(0);
    progress.markDone(1);
    progress.markDone(2);
    expect(progress.complete()).toBe(true);
    expect(progress.percent()).toBe(100);
  });

  it('失败分片重排进下一批', () => {
    const chunks = planChunks(600 * 1024, 256 * 1024);
    const progress = createBlobProgress(chunks, 1);
    const batch = progress.nextBatch();
    progress.markFailed(batch[0].index);
    expect(progress.nextBatch().map((chunk) => chunk.index)).toEqual([0]);
    expect(progress.missing()).toContain(0);
  });

  it('进度按已确认字节计算', () => {
    const chunks = planChunks(600 * 1024, 256 * 1024);
    const progress = createBlobProgress(chunks, 3);
    progress.markDone(0);
    expect(progress.uploadedBytes()).toBe(256 * 1024);
    expect(progress.percent()).toBe(42);
  });

  it('摘要校验', () => {
    const sha1 = 'a'.repeat(40);
    expect(verifyDigest(sha1.toUpperCase(), sha1)).toBe(true);
    expect(verifyDigest(sha1, 'b'.repeat(40))).toBe(false);
    expect(verifyDigest('short', 'short')).toBe(false);
    expect(verifyDigest('z'.repeat(40), 'z'.repeat(40))).toBe(false);
  });
});
