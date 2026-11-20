/**
 * @jest-environment node
 */
// info MCP 工具刷新屏障单元测试
// info 覆盖无在途刷新、等待完成、失败吞掉、并发刷新与超时兜底

import { createMcpToolRefreshBarrier } from '../mcpToolRefreshBarrier';

// info 可手动结算的 promise 对
function deferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
} {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createMcpToolRefreshBarrier', () => {
  // info 无在途刷新时不阻塞
  it('无在途刷新时立即放行', async () => {
    const barrier = createMcpToolRefreshBarrier();
    await expect(barrier.wait('srv-1')).resolves.toBeUndefined();
  });

  // info 等待方必须等到在途刷新结算后才继续
  it('等待在途刷新完成后再放行', async () => {
    const barrier = createMcpToolRefreshBarrier();
    const pending = deferred();
    const order: string[] = [];
    barrier.track('srv-1', pending.promise);

    const waiting = barrier.wait('srv-1').then(() => order.push('waited'));
    order.push('tracked');
    pending.resolve();
    await waiting;

    expect(order).toEqual(['tracked', 'waited']);
  });

  // info 刷新失败不向等待方传播，工具视图继续按现有快照处理
  it('刷新失败不向等待方抛出', async () => {
    const barrier = createMcpToolRefreshBarrier();
    const pending = deferred();
    barrier.track('srv-1', pending.promise);
    const waiting = barrier.wait('srv-1');
    pending.reject(new Error('list failed'));
    await expect(waiting).resolves.toBeUndefined();
  });

  // info 同一服务器重叠刷新时等待全部在途任务
  it('并发刷新全部结算后才放行', async () => {
    const barrier = createMcpToolRefreshBarrier();
    const first = deferred();
    const second = deferred();
    barrier.track('srv-1', first.promise);
    barrier.track('srv-1', second.promise);

    const order: string[] = [];
    const waiting = barrier.wait('srv-1').then(() => order.push('done'));
    first.resolve();
    await Promise.resolve();
    order.push('first');
    second.resolve();
    await waiting;

    expect(order).toEqual(['first', 'done']);
  });

  // info 刷新长期不返回时按超时放行，避免调用收尾被拖住
  it('超时后放行不阻塞调用收尾', async () => {
    jest.useFakeTimers();
    const barrier = createMcpToolRefreshBarrier();
    barrier.track('srv-1', deferred().promise);
    const waiting = barrier.wait('srv-1', 20);
    jest.advanceTimersByTime(20);
    await expect(waiting).resolves.toBeUndefined();
    jest.useRealTimers();
  });
});
