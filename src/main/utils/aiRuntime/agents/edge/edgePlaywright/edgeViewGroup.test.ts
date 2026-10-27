// info edgeViewGroup 纯逻辑单测：CDP 消息路由（浏览器级就地处理/会话级透传/未处理错误）
// info 覆盖：浏览器级方法就地合成响应、会话级命令透传视图 debugger、无法路由返回错误响应、
// info sendCDPMessage fire-and-forget 的异常捕获（f9 修复）。

import { EdgeViewGroup } from './edgeViewGroup';
import { EdgeViewDebugger, EdgeDebuggerTransport } from './edgeViewDebugger';
import { EdgeViewRegistry } from './edgeViewRegistry';
import { EdgeCdpResponse, EdgeCdpEventMessage, EdgeViewAudience } from './types';
import { aiLogger } from '../../../../logger';

// info 构造可注入的伪 transport：记录透传命令，并可模拟底层 CDP 事件回流
function createFakeTransport(): EdgeDebuggerTransport & {
  sent: Array<{ method: string; params?: unknown; sessionId?: string }>;
} {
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
    onMessage: () => {
      /* 无消息回流 */
    },
    offMessage: () => {
      /* 无消息回流 */
    },
    onDetach: () => {
      /* 无外部 detach */
    },
    offDetach: () => {
      /* 无外部 detach */
    },
    sent,
  };
}

// info 构造伪 webContents（仅提供组建 targetInfo 所需的标题/URL）
function fakeWebContents(tabId: string): unknown {
  return {
    id: 1,
    getTitle: () => `Title-${tabId}`,
    getURL: () => 'https://example.com/',
  };
}

// info 构造最小伪注册表（仅提供组机制使用的查询/监听面）
function createFakeRegistry(
  views: Map<string, unknown>,
): EdgeViewRegistry {
  return {
    getWebContents: (tabId: string) => views.get(tabId),
    getAllViews: () =>
      Array.from(views, ([tabId, webContents]) => ({ tabId, webContents, audiences: [] as EdgeViewAudience[] })),
    onDidCreateView: () => undefined,
    onDidChangeAudience: () => undefined,
    onDidDestroyView: () => undefined,
  } as unknown as EdgeViewRegistry;
}

// info 构造一个含指定视图的组（共享同一 debugger 与伪 transport）
function createGroup(viewIds: string[]): {
  group: EdgeViewGroup;
  transport: ReturnType<typeof createFakeTransport>;
  debuggerOwner: EdgeViewDebugger;
} {
  const transport = createFakeTransport();
  const debuggerOwner = new EdgeViewDebugger(transport);
  const registry = createFakeRegistry(
    new Map(viewIds.map((tabId) => [tabId, fakeWebContents(tabId)])),
  );
  const group = new EdgeViewGroup(
    'group-1',
    { audience: { type: 'agent', sessionId: 's1' } },
    {
      registry,
      createDebugger: () => debuggerOwner,
    },
  );
  return { group, transport, debuggerOwner };
}

// info 等待微任务 + 宏任务排空（_dispatch 为异步，响应经事件广播）
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('EdgeViewGroup', () => {
  test('浏览器级方法就地合成响应（Browser.getVersion）', async () => {
    const { group } = createGroup(['tab-1']);
    await group.addView('tab-1');
    const messages: Array<EdgeCdpResponse | EdgeCdpEventMessage> = [];
    group.onCDPMessage((message) => messages.push(message));

    group.sendCDPMessage({ id: 1, method: 'Browser.getVersion' });
    await flush();

    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ id: 1, sessionId: undefined });
    expect((messages[0] as EdgeCdpResponse).result).toMatchObject({
      product: 'Yuna-Edge/0.0.2',
    });
  });

  test('会话级命令透传视图 debugger 并回传响应', async () => {
    const { group, transport } = createGroup(['tab-1']);
    await group.addView('tab-1');
    const messages: Array<EdgeCdpResponse | EdgeCdpEventMessage> = [];
    group.onCDPMessage((message) => messages.push(message));

    group.sendCDPMessage({
      id: 2,
      method: 'Page.reload',
      params: { ignoreCache: true },
      sessionId: 'edge-view-tab-1',
    });
    await flush();

    // info 透传至视图 debugger 底层 transport
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0]).toMatchObject({ method: 'Page.reload', params: { ignoreCache: true } });
    // info 响应原路回传（带合成会话 id）
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ id: 2, sessionId: 'edge-view-tab-1' });
    expect((messages[0] as EdgeCdpResponse).result).toEqual({ ok: true });
  });

  test('无法路由的方法返回错误响应', async () => {
    const { group } = createGroup(['tab-1']);
    await group.addView('tab-1');
    const messages: Array<EdgeCdpResponse | EdgeCdpEventMessage> = [];
    group.onCDPMessage((message) => messages.push(message));

    group.sendCDPMessage({ id: 3, method: 'Foo.bar' });
    await flush();

    expect(messages).toHaveLength(1);
    expect((messages[0] as EdgeCdpResponse).error).toMatchObject({ code: -32601 });
  });

  test('Target.setDiscoverTargets 浏览器级静默接受（对齐 VS Code ensureAttached）', async () => {
    const { group } = createGroup(['tab-1']);
    await group.addView('tab-1');
    const messages: Array<EdgeCdpResponse | EdgeCdpEventMessage> = [];
    group.onCDPMessage((message) => messages.push(message));

    group.sendCDPMessage({
      id: 5,
      method: 'Target.setDiscoverTargets',
      params: { discover: true },
    });
    await flush();

    const response = messages.find((m) => (m as EdgeCdpResponse).id === 5) as EdgeCdpResponse;
    expect(response.error).toBeUndefined();
    expect(response.result).toEqual({});
  });

  test('sendCDPMessage 捕获 _dispatch 异常并记录日志（fire-and-forget 修复）', async () => {
    const { group } = createGroup([]);
    const warnSpy = jest.spyOn(aiLogger, 'warn').mockImplementation(() => undefined);
    try {
      // info createView 未配置时 createTarget 抛错 → _dispatch 拒绝，应由 sendCDPMessage 捕获
      group.sendCDPMessage({ id: 4, method: 'Target.createTarget', params: { url: 'https://x' } });
      await flush();
      expect(warnSpy).toHaveBeenCalled();
      const logArgs = warnSpy.mock.calls.map((call) => call.join(' '));
      expect(logArgs.some((text) => text.includes('CDP 消息分发失败'))).toBe(true);
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('disposeBrowserContext 仅销毁所属上下文视图，不误伤默认上下文视图', async () => {
    const { group } = createGroup(['tab-1', 'tab-2']);
    await group.addView('tab-1');
    await group.addView('tab-2');
    const messages: Array<EdgeCdpResponse | EdgeCdpEventMessage> = [];
    group.onCDPMessage((message) => messages.push(message));

    // info 创建独立 browser context（视图均属默认上下文）
    group.sendCDPMessage({ id: 10, method: 'Target.createBrowserContext' });
    await flush();
    const createResp = messages[messages.length - 1] as EdgeCdpResponse;
    const ctxId = (createResp.result as { browserContextId: string }).browserContextId;
    expect(ctxId).toMatch(/^edge-ctx-/);

    // info 销毁该独立 context：默认上下文视图应全部保留
    group.sendCDPMessage({
      id: 11,
      method: 'Target.disposeBrowserContext',
      params: { browserContextId: ctxId },
    });
    await flush();

    expect(group.getTargetInfos().map((t) => t.targetId).sort()).toEqual(['tab-1', 'tab-2']);
  });

  test('disposeBrowserContext 对非组自有 context 抛错', async () => {
    const { group } = createGroup(['tab-1']);
    await group.addView('tab-1');
    await expect(
      group.disposeBrowserContext('default'),
    ).rejects.toThrow(/Can only dispose browser contexts created by this group/);
  });

  test('createBrowserContext 序号单调递增，销毁后不复用 id', async () => {
    const { group } = createGroup(['tab-1']);
    const first = group.createBrowserContext();
    await group.disposeBrowserContext(first);
    const second = group.createBrowserContext();
    // info 基于 size+1 的旧实现在销毁后可能复用序号导致冲突；单调计数器保证不重复
    expect(first).not.toBe(second);
    expect(second).toMatch(/^edge-ctx-\d+$/);
  });

  test('键盘翻译：nativeVirtualKeyCode 跨平台回退（非 Windows 平台）', async () => {
    const { group, transport } = createGroup(['tab-1']);
    await group.addView('tab-1');

    group.sendCDPMessage({
      id: 30,
      method: 'Input.dispatchKeyEvent',
      params: { type: 'rawKeyDown', key: 'A', code: 'KeyA', nativeVirtualKeyCode: 65 },
      sessionId: 'edge-view-tab-1',
    });
    await flush();

    const evalCall = transport.sent.find((s) => s.method === 'Runtime.evaluate');
    expect(evalCall).toBeDefined();
    const expression = (evalCall?.params as { expression: string }).expression;
    expect(expression).toContain('keyCode: 65');
    expect(expression).toContain('key: "A"');
  });

  test('键盘翻译：Enter 隐式提交优先触发 form 内 submit 按钮', async () => {
    const { group, transport } = createGroup(['tab-1']);
    await group.addView('tab-1');

    group.sendCDPMessage({
      id: 31,
      method: 'Input.dispatchKeyEvent',
      params: { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 0 },
      sessionId: 'edge-view-tab-1',
    });
    await flush();

    const evalCall = transport.sent.find((s) => s.method === 'Runtime.evaluate');
    expect(evalCall).toBeDefined();
    const expression = (evalCall?.params as { expression: string }).expression;
    expect(expression).toContain('input[type=submit], button[type=submit]');
    expect(expression).toContain('btn.click()');
  });

  test('键盘翻译：无 keyCode 字段时回退为 0 不崩溃', async () => {
    const { group, transport } = createGroup(['tab-1']);
    await group.addView('tab-1');

    group.sendCDPMessage({
      id: 32,
      method: 'Input.dispatchKeyEvent',
      params: { type: 'char', key: 'x', code: 'KeyX' },
      sessionId: 'edge-view-tab-1',
    });
    await flush();

    const evalCall = transport.sent.find((s) => s.method === 'Runtime.evaluate');
    expect(evalCall).toBeDefined();
    expect((evalCall?.params as { expression: string }).expression).toContain('keyCode: 0');
  });
});
