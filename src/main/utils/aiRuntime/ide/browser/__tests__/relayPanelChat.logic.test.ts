/**
 * @jest-environment node
 */
// info 侧栏对话扩展侧逻辑单测：流式增量合并/收尾、提交接线、对话 op 转发

import { createExtensionSandbox } from './helpers/extensionSandbox';

interface ChatMessage {
  role: string;
  text: string;
  status?: string;
}

interface ChatStore {
  appendAssistantDelta(text: string, kind?: string): void;
  finishAssistant(status: string): void;
  appendMessage(message: Record<string, unknown>): unknown;
  setModels(models: unknown[], modelKey: string): void;
  getSnapshot(): { working: boolean; active: { messages: ChatMessage[] } | null };
}

interface SessionModule {
  createPanelStore(options?: { now?: () => number; seed?: number }): ChatStore;
}

interface ActionsModule {
  createActions(ctx: Record<string, unknown>): { submit(): Promise<void> };
}

interface HandlersModule {
  createPanelRequestHandler(
    ctx: Record<string, unknown>,
  ): (request: Record<string, unknown>) => Promise<unknown>;
}

/** 读取面板命名空间 */
function panelOf(sandbox: ReturnType<typeof createExtensionSandbox>): Record<string, unknown> {
  return sandbox.relay().panel as Record<string, unknown>;
}

describe('侧栏对话：流式增量与收尾', () => {
  const sandbox = createExtensionSandbox();
  sandbox.run('panel/session-core.js');
  sandbox.run('panel/session.js');
  const session = panelOf(sandbox).session as SessionModule;

  it('增量合并到同一条 streaming 助手消息', () => {
    const store = session.createPanelStore({ now: () => 1000, seed: 1 });
    store.appendAssistantDelta('你');
    store.appendAssistantDelta('好');
    const messages = store.getSnapshot().active?.messages ?? [];
    const assistant = messages.filter((m) => m.role === 'assistant');
    expect(assistant).toHaveLength(1);
    expect(assistant[0]?.text).toBe('你好');
    expect(assistant[0]?.status).toBe('streaming');
  });

  it('收尾 completed / aborted', () => {
    const done = session.createPanelStore({ now: () => 1000, seed: 1 });
    done.appendAssistantDelta('x');
    done.finishAssistant('completed');
    const doneMsg = (done.getSnapshot().active?.messages ?? []).at(-1);
    expect(doneMsg?.status).toBe('done');

    const aborted = session.createPanelStore({ now: () => 1000, seed: 1 });
    aborted.appendAssistantDelta('y');
    aborted.finishAssistant('aborted');
    const abortMsg = (aborted.getSnapshot().active?.messages ?? []).at(-1);
    expect(abortMsg?.status).toBe('aborted');
  });
});

describe('侧栏对话：提交接线', () => {
  const sandbox = createExtensionSandbox();
  sandbox.run('panel/composer.js');
  sandbox.run('panel/session-core.js');
  sandbox.run('panel/session.js');
  sandbox.run('panel/actions.js');
  const panel = panelOf(sandbox);

  /** 构建带记录能力的 actions */
  function buildActions(store: ChatStore, chips: unknown[] = []) {
    const requests: Record<string, unknown>[] = [];
    const composerEl = { value: '你好' };
    const state: Record<string, unknown> = { chips, teachSteps: [], recording: false };
    const view = {
      byId: (id: string) => (id === 'relay-composer' ? composerEl : {}),
      setBusy: () => undefined,
      showError: () => undefined,
      renderChips: () => undefined,
      renderCapture: () => undefined,
      renderTeachSteps: () => undefined,
      renderTutorial: () => undefined,
    };
    const actions = (panel.actions as ActionsModule).createActions({
      view,
      store,
      composer: panel.composer,
      tutorial: { generateTutorial: () => '' },
      request: (body: Record<string, unknown>) => {
        requests.push(body);
        return Promise.resolve(null);
      },
      activeTab: async () => null,
      refreshTabs: async () => undefined,
      toggleModelMenu: () => undefined,
      state,
      ensureSession: async () => 'k1',
    });
    return { actions, requests, composerEl, state };
  }

  it('submit 先确保会话再发送，并置 working', async () => {
    const store = (panel.session as SessionModule).createPanelStore({ now: () => 1000, seed: 1 });
    const { actions, requests, composerEl } = buildActions(store);
    await actions.submit();
    expect(requests).toContainEqual({ op: 'send', sessionKey: 'k1', text: '你好' });
    expect(store.getSnapshot().working).toBe(true);
    expect(composerEl.value).toBe('');
  });

  it('submit 携带选中模型', async () => {
    const store = (panel.session as SessionModule).createPanelStore({ now: () => 1000, seed: 1 });
    store.setModels([{ id: 'm1', provider: 'p', name: 'M1', key: 'p/m1' }], 'p/m1');
    const { actions, requests } = buildActions(store);
    await actions.submit();
    expect(requests).toContainEqual({ op: 'send', sessionKey: 'k1', text: '你好', model: 'p/m1' });
  });

  it('submit 携带标签上下文（组装 chrome-tab 标签）', async () => {
    const store = (panel.session as SessionModule).createPanelStore({ now: () => 1000, seed: 1 });
    const chip = { target: 'PAGEab12.7', url: 'https://example.com', title: '示例', viewport: null };
    const { actions, requests } = buildActions(store, [chip]);
    await actions.submit();
    const send = requests.find((r) => r.op === 'send') as Record<string, unknown> | undefined;
    expect(send).toBeDefined();
    const sentText = String(send?.text);
    expect(sentText).toContain('chrome-tab');
    expect(sentText).toContain('PAGEab12.7');
    expect(sentText).toContain('你好');
  });

  it('submit 携带暂存截图并在发送后清空', async () => {
    const store = (panel.session as SessionModule).createPanelStore({ now: () => 1000, seed: 1 });
    const { actions, requests, state } = buildActions(store);
    state.pendingImage = { data: 'AAAA', mimeType: 'image/png' };
    await actions.submit();
    const send = requests.find((r) => r.op === 'send') as Record<string, unknown> | undefined;
    expect(send?.images).toEqual([{ data: 'AAAA', mimeType: 'image/png' }]);
    expect(state.pendingImage).toBeNull();
  });

  it('captureActive 暂存截图供下条消息携带', async () => {
    const store = (panel.session as SessionModule).createPanelStore({ now: () => 1000, seed: 1 });
    const requests: Record<string, unknown>[] = [];
    const state: Record<string, unknown> = { chips: [], teachSteps: [], recording: false };
    const actions = (panel.actions as ActionsModule).createActions({
      view: {
        byId: () => ({}),
        setBusy: () => undefined,
        showError: () => undefined,
        renderChips: () => undefined,
        renderCapture: () => undefined,
        renderTeachSteps: () => undefined,
        renderTutorial: () => undefined,
      },
      store,
      composer: panel.composer,
      tutorial: { generateTutorial: () => '' },
      request: (body: Record<string, unknown>) => {
        requests.push(body);
        return Promise.resolve(
          body.op === 'capture'
            ? { image: { type: 'image', data: 'ZZ', mimeType: 'image/png' }, width: 2, height: 2 }
            : null,
        );
      },
      activeTab: async () => ({ tabId: 1, url: 'https://x', title: 'X' }),
      refreshTabs: async () => undefined,
      toggleModelMenu: () => undefined,
      state,
      ensureSession: async () => 'k1',
    });
    await (actions as unknown as { captureActive(): Promise<void> }).captureActive();
    expect(state.pendingImage).toEqual({ data: 'ZZ', mimeType: 'image/png' });
  });
});

describe('侧栏对话：worker op 转发', () => {
  const sandbox = createExtensionSandbox();
  sandbox.run('worker/panel-handlers.js');
  const handlers = sandbox.relay().panelHandlers as HandlersModule;

  it('open/send/cancel 转发到 postPanel 并返回 null', async () => {
    const forwarded: Record<string, unknown>[] = [];
    const handle = handlers.createPanelRequestHandler({
      getRelayStatus: () => ({}),
      readActiveTab: async () => null,
      teachCollector: {},
      postPanel: (frame: Record<string, unknown>) => {
        forwarded.push(frame);
      },
    });
    await expect(handle({ op: 'open', title: 'T', cwd: '/w' })).resolves.toBeNull();
    await expect(handle({ op: 'send', sessionKey: 'k', text: 'hi' })).resolves.toBeNull();
    await expect(handle({ op: 'cancel', sessionKey: 'k' })).resolves.toBeNull();
    expect(forwarded.map((f) => f.op)).toEqual(['open', 'send', 'cancel']);
  });

  it('models 有 postPanel 时转发主进程并返回 null', async () => {
    const forwarded: Record<string, unknown>[] = [];
    const handle = handlers.createPanelRequestHandler({
      getRelayStatus: () => ({}),
      readActiveTab: async () => null,
      teachCollector: {},
      postPanel: (frame: Record<string, unknown>) => {
        forwarded.push(frame);
      },
    });
    await expect(handle({ op: 'models' })).resolves.toBeNull();
    expect(forwarded).toEqual([{ op: 'models' }]);
  });

  it('models 无 postPanel 时回退本地缓存', async () => {
    const fallback = createExtensionSandbox({
      globals: {
        chrome: {
          storage: {
            local: {
              get: async () => ({ 'yuna.panel.models': [{ key: 'p/m1', name: 'M1' }] }),
            },
          },
        },
      },
    });
    fallback.run('worker/protocol.js');
    fallback.run('worker/panel-handlers.js');
    const fallbackHandlers = fallback.relay().panelHandlers as HandlersModule;
    const handle = fallbackHandlers.createPanelRequestHandler({
      getRelayStatus: () => ({}),
      readActiveTab: async () => null,
      teachCollector: {},
    });
    await expect(handle({ op: 'models' })).resolves.toEqual([{ key: 'p/m1', name: 'M1' }]);
  });
});
