import { createMcpElicitationBroker } from '../mcpElicitationBrokerCore';
import type { McpElicitInput } from '../dataPlane/types';

/** 构造测试表单入参 */
function input(sessionId: string, message: string, signal?: AbortSignal): McpElicitInput {
  return {
    sessionId,
    serverId: 'server-1',
    serverName: '测试服务',
    request: {
      message,
      requestedSchema: {
        type: 'object',
        properties: { value: { type: 'string' } },
      },
    },
    ...(signal ? { signal } : {}),
  };
}

describe('mcpElicitationBrokerCore', () => {
  it('按会话 FIFO 激活并惰性跳过已中止的排队项', async () => {
    const broker = createMcpElicitationBroker({ timeoutMs: 60_000 });
    const first = broker.ask(input('session-1', 'first'));
    const abortSecond = new AbortController();
    const second = broker.ask(input('session-1', 'second', abortSecond.signal));
    const third = broker.ask(input('session-1', 'third'));
    abortSecond.abort();
    await expect(second).resolves.toEqual({ action: 'cancel' });
    expect(broker.listPending('session-1').map((item) => item.request.message)).toEqual(['first', 'third']);
    expect(broker.respond('session-1', broker.listPending('session-1')[0]!.requestId, { action: 'decline' })).toBe(true);
    await expect(first).resolves.toEqual({ action: 'decline' });
    const active = broker.listPending('session-1')[0]!;
    expect(active.request.message).toBe('third');
    expect(broker.respond('session-1', active.requestId, { action: 'accept', content: { value: 'ok' } })).toBe(true);
    await expect(third).resolves.toEqual({ action: 'accept', content: { value: 'ok' } });
  });

  it('取消会话时关闭活动项与全部排队项并清空索引', async () => {
    const broker = createMcpElicitationBroker({ timeoutMs: 60_000 });
    const first = broker.ask(input('session-2', 'first'));
    const second = broker.ask(input('session-2', 'second'));
    expect(broker.cancelSession('session-2')).toBe(2);
    await expect(first).resolves.toEqual({ action: 'cancel' });
    await expect(second).resolves.toEqual({ action: 'cancel' });
    expect(broker.listPending()).toEqual([]);
  });
});
