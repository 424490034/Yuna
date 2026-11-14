/**
 * workerRpcCore 单测：请求/响应往返、流事件顺序、取消、链路关闭拒绝在途请求。
 */

import {
  createInMemoryRpcPair,
  createWorkerRpcLink,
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
