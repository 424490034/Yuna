// info edgeViewDebugger 纯逻辑单测（拦截器链 + CdpRequest 校验 + attach/目标发现路由）
// info 覆盖：拦截器短路返回合成响应、非法 CdpRequest 抛 EDGE_CDP_MESSAGE_INVALID、
// info 拦截器放行时透传到底层 transport、attach 配置自动附加与目标发现、
// info attachedToTarget 事件驱动目标发现与 session 创建。

import { EdgeViewDebugger, EdgeDebuggerTransport } from './edgeViewDebugger';
import { EDGE_CDP_MESSAGE_INVALID, EdgeCDPTargetInfo } from './types';

// info 构造一个可注入的伪 transport：记录透传命令，并可模拟底层 CDP 事件回流
function createFakeTransport(): EdgeDebuggerTransport & {
  sent: Array<{ method: string; params?: unknown; sessionId?: string }>;
  emitMessage(method: string, params?: unknown, sessionId?: string): void;
} {
  const listeners = new Set<(method: string, params: unknown, sessionId?: string) => void>();
  const sent: Array<{ method: string; params?: unknown; sessionId?: string }> = [];
  return {
    isAttached: () => true,
    attach: () => {
      /* 伪附加无副作用 */
    },
    detach: () => {
      /* 伪分离无副作用 */
    },
    sendCommand: jest.fn(async (method: string, params?: unknown, sessionId?: string) => {
      sent.push({ method, params, sessionId });
      return { ok: true };
    }),
    onMessage: (listener) => {
      listeners.add(listener);
    },
    offMessage: (listener) => {
      listeners.delete(listener);
    },
    sent,
    emitMessage: (method: string, params?: unknown, sessionId?: string) => {
      for (const listener of Array.from(listeners)) {
        listener(method, params, sessionId);
      }
    },
  };
}

describe('EdgeViewDebugger', () => {
  test('拦截器短路时返回合成响应且不透传底层', async () => {
    const transport = createFakeTransport();
    const dbg = new EdgeViewDebugger(transport);
    dbg.registerCommandInterceptor((method: string) =>
      method === 'Emulation.setDeviceMetricsOverride'
        ? Promise.resolve({ synthetic: true })
        : undefined,
    );
    const result = await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width: 100 });
    expect(result).toEqual({ synthetic: true });
    expect(transport.sent).toHaveLength(0);
  });

  test('非法 CdpRequest 抛 EDGE_CDP_MESSAGE_INVALID', async () => {
    const transport = createFakeTransport();
    const dbg = new EdgeViewDebugger(transport);
    await expect(dbg.sendRequest({ id: 'bad' as unknown as number, method: 'Foo.bar' })).rejects.toThrow(
      EDGE_CDP_MESSAGE_INVALID,
    );
  });

  test('拦截器放行时透传到底层 transport sendCommand', async () => {
    const transport = createFakeTransport();
    const dbg = new EdgeViewDebugger(transport);
    dbg.registerCommandInterceptor(() => undefined);
    await dbg.sendCommand('Page.reload', { ignoreCache: true }, 'sess-1');
    expect(transport.sendCommand).toHaveBeenCalledWith('Page.reload', { ignoreCache: true }, 'sess-1');
  });

  test('首次 attach 时配置自动附加与目标发现', async () => {
    const transport = createFakeTransport();
    transport.isAttached = () => false;
    const dbg = new EdgeViewDebugger(transport);
    await dbg.attach();
    expect(transport.sendCommand).toHaveBeenCalledWith('Target.setAutoAttach', {
      autoAttach: true,
      flatten: true,
      waitForDebuggerOnStart: false,
    });
    expect(transport.sendCommand).toHaveBeenCalledWith('Target.setDiscoverTargets', {
      discover: true,
    });
  });

  test('attachedToTarget 事件驱动目标发现与 session 创建', async () => {
    const transport = createFakeTransport();
    transport.isAttached = () => false;
    const dbg = new EdgeViewDebugger(transport);
    const discovered: string[] = [];
    const created: string[] = [];
    // 注册监听需先 attach，以建立底层消息回流传入
    dbg.onTargetDiscovered((info: EdgeCDPTargetInfo) => discovered.push(info.targetId));
    dbg.onSessionCreated(({ session }) => created.push(session.sessionId));
    await dbg.attach();
    const targetInfo: EdgeCDPTargetInfo = {
      targetId: 't-1',
      type: 'page',
      title: '',
      url: '',
      attached: true,
      canAccessOpener: true,
    };
    transport.emitMessage('Target.attachedToTarget', {
      sessionId: 's-1',
      targetInfo,
      waitingForDebugger: false,
    });
    expect(discovered).toEqual(['t-1']);
    expect(created).toEqual(['s-1']);
  });
});