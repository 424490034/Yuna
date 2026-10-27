// info edgeViewDebugger 纯逻辑单测（拦截器链 + CdpRequest 校验 + attach/目标发现路由）
// info 覆盖：拦截器短路返回合成响应、非法 CdpRequest 抛 EDGE_CDP_MESSAGE_INVALID、
// info 拦截器放行时透传到底层 transport、attach 配置自动附加与目标发现、
// info attachedToTarget 事件驱动目标发现与 session 创建。

import { EdgeViewDebugger, EdgeDebuggerTransport } from './edgeViewDebugger';
import { EDGE_CDP_MESSAGE_INVALID, EdgeCDPTargetInfo } from './types';

// info 构造一个可注入的伪 transport：记录透传命令，并可模拟底层 CDP 事件回流与外部 detach
function createFakeTransport(): EdgeDebuggerTransport & {
  sent: Array<{ method: string; params?: unknown; sessionId?: string }>;
  emitMessage(method: string, params?: unknown, sessionId?: string): void;
  emitDetach(reason: string): void;
} {
  const listeners = new Set<(method: string, params: unknown, sessionId?: string) => void>();
  const detachListeners = new Set<(reason: string) => void>();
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
    onDetach: (listener) => {
      detachListeners.add(listener);
    },
    offDetach: (listener) => {
      detachListeners.delete(listener);
    },
    sent,
    emitMessage: (method: string, params?: unknown, sessionId?: string) => {
      for (const listener of Array.from(listeners)) {
        listener(method, params, sessionId);
      }
    },
    emitDetach: (reason: string) => {
      for (const listener of Array.from(detachListeners)) {
        listener(reason);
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

describe('EdgeViewDebugger（根会话分发）', () => {
  test('attachMainSession 返回空串 sessionId 的页面根会话且缓存复用', async () => {
    const transport = createFakeTransport();
    transport.isAttached = () => false;
    const dbg = new EdgeViewDebugger(transport);
    const session = await dbg.attachMainSession();
    expect(session).toBeDefined();
    // info 根会话代表页面自身：sessionId 为空串（匹配无 sessionId 的根消息）
    expect(session!.sessionId).toBe('');
    // info 再次调用返回同一实例（缓存复用）
    const again = await dbg.attachMainSession();
    expect(again).toBe(session);
  });

  test('根消息（无 sessionId）分发到主会话并触发 rootMessage 监听', async () => {
    const transport = createFakeTransport();
    transport.isAttached = () => false;
    const dbg = new EdgeViewDebugger(transport);
    const events: string[] = [];
    const roots: string[] = [];
    const session = await dbg.attachMainSession();
    session!.onEvent((event) => events.push(`${event.method}:${event.sessionId}`));
    dbg.onRootMessage((method) => roots.push(method));

    transport.emitMessage('Runtime.executionContextCreated', { id: 1 }, undefined);
    expect(events).toEqual(['Runtime.executionContextCreated:']);
    expect(roots).toEqual(['Runtime.executionContextCreated']);
  });

  test('dispose 后根消息不再分发且 attachMainSession 返回 undefined', async () => {
    const transport = createFakeTransport();
    transport.isAttached = () => false;
    const dbg = new EdgeViewDebugger(transport);
    const roots: string[] = [];
    const session = await dbg.attachMainSession();
    session!.onEvent(() => roots.push('event'));
    dbg.onRootMessage((method) => roots.push(method));

    dbg.dispose();
    transport.emitMessage('Runtime.executionContextCreated', { id: 1 }, undefined);
    expect(roots).toHaveLength(0);
    await expect(dbg.attachMainSession()).resolves.toBeUndefined();
  });
});

describe('EdgeViewDebugger（外部 detach 级联失效）', () => {
  test('外部 detach 后全部会话即刻失效且重连后目标重新发现', async () => {
    const transport = createFakeTransport();
    transport.isAttached = () => false;
    const dbg = new EdgeViewDebugger(transport);
    const discovered: string[] = [];
    const closes: string[] = [];
    dbg.onTargetDiscovered((info: EdgeCDPTargetInfo) => discovered.push(info.targetId));
    await dbg.attach();
    const targetInfo: EdgeCDPTargetInfo = {
      targetId: 't-1',
      type: 'iframe',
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
    // info 捕获已建会话的关闭通知
    dbg.onSessionCreated(({ session }) => {
      session.onClose(() => closes.push(session.sessionId));
    });
    transport.emitMessage('Target.attachedToTarget', {
      sessionId: 's-2',
      targetInfo,
      waitingForDebugger: false,
    });
    expect(discovered).toEqual(['t-1']);
    expect(closes).toEqual([]);

    // info 外部 detach（DevTools 接管/目标关闭）：会话应即刻失效
    transport.emitDetach('target closed');
    expect(closes).toEqual(['s-2']);

    // info 已知目标表清空：重连后同一目标触发重新发现（检查器据此重绑会话）
    transport.emitMessage('Target.attachedToTarget', {
      sessionId: 's-3',
      targetInfo,
      waitingForDebugger: false,
    });
    expect(discovered).toEqual(['t-1', 't-1']);
  });

  test('dispose 后外部 detach 事件安全忽略', async () => {
    const transport = createFakeTransport();
    transport.isAttached = () => false;
    const dbg = new EdgeViewDebugger(transport);
    await dbg.attach();
    dbg.dispose();
    expect(() => transport.emitDetach('target closed')).not.toThrow();
  });
});