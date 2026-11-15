/**
 * workerRpcCore 单测：请求/响应往返、流事件顺序、取消、链路关闭拒绝在途请求。
 */

import {
  createInMemoryRpcPair,
  createWorkerRpcLink,
  deserializeWorkerError,
  serializeWorkerError,
  WorkerRpcClosedError,
  WorkerRpcRemoteError,
  type WorkerRpcEndpoint,
  type WorkerRpcFrame,
} from './workerRpcCore';

describe('createWorkerRpcLink', () => {
  it('请求/响应往返：call 返回对端处理器结果', async () => {
    const pair = createInMemoryRpcPair();
    pair.right.handle('add', (a: unknown, b: unknown) => Number(a) + Number(b));
    await expect(pair.left.call<number>('add', 1, 2)).resolves.toBe(3);
    pair.close();
  });

  it('对端未注册方法：以远端错误 reject（带方法名）', async () => {
    const pair = createInMemoryRpcPair();
    await expect(pair.left.call('missing')).rejects.toThrow('对端未注册 RPC 方法: missing');
    pair.close();
  });

  it('处理器抛错：错误名与消息跨线程重建', async () => {
    const pair = createInMemoryRpcPair();
    pair.right.handle('boom', () => {
      const error = new Error('设备不可用');
      error.name = 'DeviceError';
      throw error;
    });
    await expect(pair.left.call('boom')).rejects.toMatchObject({
      name: 'DeviceError',
    });
    await expect(pair.left.call('boom')).rejects.toBeInstanceOf(WorkerRpcRemoteError);
    pair.close();
  });

  it('流事件与通知顺序与发送顺序一致', async () => {
    const pair = createInMemoryRpcPair();
    const received: string[] = [];
    pair.right.onEvent((name) => received.push(`event:${name}`));
    pair.right.onNotify('beat', (value: unknown) => received.push(`note:${String(value)}`));
    pair.left.emitEvent('step', { step: 1 });
    pair.left.notify('beat', 1);
    pair.left.emitEvent('step', { step: 2 });
    pair.left.notify('beat', 2);
    // info 内存端点同步投递，无需等待
    expect(received).toEqual(['event:step', 'note:1', 'event:step', 'note:2']);
    pair.close();
  });

  it('取消：本地在途请求以 AbortError reject，对端收到 onCancel', async () => {
    const cancelled: Array<{ id: number; reason: string | undefined }> = [];
    const pair = createInMemoryRpcPair({
      onRightCancel: (id, reason) => cancelled.push({ id, reason }),
    });
    pair.right.handle('slow', () => new Promise(() => undefined));
    const pending = pair.left.call('slow');
    const id = 1;
    pair.left.cancel(id, '用户中止');
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(cancelled).toEqual([{ id, reason: '用户中止' }]);
    pair.close();
  });

  it('链路关闭：全部在途请求以明确错误 reject，后续调用立即失败', async () => {
    const pair = createInMemoryRpcPair();
    pair.right.handle('slow', () => new Promise(() => undefined));
    const pending = pair.left.call('slow');
    pair.close('worker 崩溃');
    await expect(pending).rejects.toBeInstanceOf(WorkerRpcClosedError);
    await expect(pair.left.call('slow')).rejects.toBeInstanceOf(WorkerRpcClosedError);
    expect(pair.left.closed).toBe(true);
  });

  it('传输端点发送抛错：仅本次调用失败，链路保持可用', async () => {
    let fail = true;
    const leftEndpoint: WorkerRpcEndpoint = {
      send: (frame: WorkerRpcFrame) => {
        if (fail) {
          throw new Error('端口已关闭');
        }
        void frame;
      },
      listen: () => () => undefined,
    };
    const link = createWorkerRpcLink(leftEndpoint, { name: 'broken' });
    await expect(link.call('x')).rejects.toThrow('端口已关闭');
    fail = false;
    const pending = link.call('x');
    link.close('done');
    await expect(pending).rejects.toBeInstanceOf(WorkerRpcClosedError);
  });

  it('错误元数据往返：statusCode/code/cause 保留并恢复为 Error 实例', async () => {
    const cause = new Error('上游 401');
    (cause as Error & { statusCode?: number }).statusCode = 401;
    const source = new Error('rate limited');
    (source as Error & { statusCode?: number; code?: string }).statusCode = 429;
    (source as Error & { statusCode?: number; code?: string }).code = 'rate_limited';
    (source as Error & { cause?: unknown }).cause = cause;
    const restored = deserializeWorkerError(serializeWorkerError(source));
    expect(restored).toBeInstanceOf(Error);
    expect(restored).toMatchObject({
      name: 'Error',
      message: 'rate limited',
      statusCode: 429,
      code: 'rate_limited',
    });
    expect(restored.cause).toBeInstanceOf(Error);
    expect(restored.cause).toMatchObject({ message: '上游 401', statusCode: 401 });
  });

  it('RPC 错误帧保留 statusCode（账户轮换分类依赖）', async () => {
    const pair = createInMemoryRpcPair();
    pair.right.handle('limited', () => {
      const error = new Error('请求过于频繁');
      (error as Error & { statusCode?: number }).statusCode = 429;
      throw error;
    });
    await expect(pair.left.call('limited')).rejects.toMatchObject({
      statusCode: 429,
      name: 'Error',
    });
    pair.close();
  });

  it('错误元数据往返：循环 cause 不递归溢出', () => {
    const first = new Error('first');
    const second = new Error('second');
    (first as Error & { cause?: unknown }).cause = second;
    (second as Error & { cause?: unknown }).cause = first;
    const payload = serializeWorkerError(first);
    const restored = deserializeWorkerError(payload);
    expect(restored.message).toBe('first');
    expect(restored.cause).toBeInstanceOf(Error);
    const nested = (restored.cause as Error & { cause?: Error }).cause;
    expect(nested).toBeInstanceOf(Error);
    expect(String(nested?.message)).toContain('循环引用');
  });

  it('响应含嵌套函数：返回值剔除函数且可 structuredClone', async () => {
    const pair = createInMemoryRpcPair();
    pair.right.handle('nested', () => ({
      text: 'ok',
      deep: { value: 1, fn: () => '不可克隆' },
      list: [{ fn: () => 1 }, 'keep'],
    }));
    const value = await pair.left.call<{
      text: string;
      deep: { value: number; fn?: unknown };
      list: unknown[];
    }>('nested');
    expect(value.text).toBe('ok');
    expect(value.deep.value).toBe(1);
    expect(value.deep.fn).toBeUndefined();
    expect(() => structuredClone(value)).not.toThrow();
    pair.close();
  });

  it('响应安全化失败（getter 抛错）：回明确错误而非 DataCloneError', async () => {
    const pair = createInMemoryRpcPair();
    pair.right.handle('poisoned', () => {
      const poisoned: Record<string, unknown> = {};
      Object.defineProperty(poisoned, 'boom', {
        enumerable: true,
        get() {
          throw new Error('属性读取失败');
        },
      });
      return poisoned;
    });
    let caught: unknown;
    try {
      await pair.left.call('poisoned');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(WorkerRpcRemoteError);
    expect((caught as Error).name).not.toBe('DataCloneError');
    expect((caught as Error).message).toContain('RPC 响应无法跨线程序列化: 属性读取失败');
    pair.close();
  });

  it('远端错误类可区分（AbortError 与普通错误）', async () => {
    const pair = createInMemoryRpcPair();
    pair.right.handle('abort', () => {
      const error = new Error('已中止');
      error.name = 'AbortError';
      throw error;
    });
    await expect(pair.left.call('abort')).rejects.toBeInstanceOf(WorkerRpcRemoteError);
    await expect(pair.left.call('abort').catch((error: unknown) => String(error))).resolves.toContain('已中止');
    pair.close();
  });
});
