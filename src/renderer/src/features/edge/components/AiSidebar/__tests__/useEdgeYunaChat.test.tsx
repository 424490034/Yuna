// info Edge 侧栏嵌入会话测试：browser 信封、流式事件、自动建会、审批回写与降级
import { act, renderHook } from '@testing-library/react';
import { embeddedChatState } from '../../../../ai/yunaPanel/__tests__/helpers/embeddedChatStore';
import {
  STRUCTURED_BASE_IDS,
  STRUCTURED_ITEM_IDS,
  STRUCTURED_SEND_SEGMENTS,
} from '../../../../ai/yunaPanel/__tests__/helpers/sendSegmentsFixture';
import type { EdgeTabInfo } from '../types';
import type { EdgeWebViewRef } from '../../EdgeWebView';

// info panelEntry 完整闭包依赖 import.meta.env 与 worker，测试以契约桩替代
jest.mock(
  '../../../../../../packages/ide/src/features/yuna/panelEntry',
  () => jest.requireActual('../../../../ai/yunaPanel/__tests__/helpers/embeddedChatPanelEntry'),
);

import { useEdgeYunaChat } from '../hooks/useEdgeYunaChat';

// info 事件监听器
type ShellListener = (payload: unknown) => void;
// info 测试壳
interface MockShell {
  // info 通道调用
  invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]>;
  // info 事件订阅
  subscribeChat: (listener: ShellListener) => () => void;
}

// info 当前测试壳
let shell: MockShell;
// info 事件监听集合
let listeners: Set<ShellListener>;
// info 建会失败开关
let failCreate = false;

// info 当前标签
const TAB: EdgeTabInfo = { id: 'tab-1', title: '示例页', url: 'https://example.com/a' };

// info 截图附件虚拟路径（workspace:saveAttachment 落盘结果）
const SHOT = '.yuna/ide-attachments/1700000000000-abc123-shot.png';

// info 安装测试壳到 window
function installShell(): void {
  listeners = new Set<ShellListener>();
  const invoke = jest.fn(async (channel: string, ..._args: unknown[]) => {
    if (channel === 'threads:listLight') {
      return { threads: embeddedChatState.threads, currentId: embeddedChatState.currentId };
    }
    if (channel === 'threads:messages') {
      return { ok: true, messages: embeddedChatState.messages };
    }
    if (channel === 'threads:create') {
      if (failCreate) {
        return { ok: false };
      }
      embeddedChatState.threads = [{ id: 't2', title: '新会话' }, ...embeddedChatState.threads];
      return { id: 't2' };
    }
    if (channel === 'threads:setModelId') {
      const threadId = String(_args[0] ?? '');
      const modelId = String(_args[1] ?? '');
      embeddedChatState.threads = embeddedChatState.threads.map((row) =>
        row.id === threadId ? { ...row, modelId: modelId || undefined } : row,
      );
      return { ok: true };
    }
    if (channel === 'workspace:saveAttachment') {
      return { ok: true, relPath: SHOT };
    }
    return { ok: true };
  });
  shell = {
    invoke,
    subscribeChat: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  (window as unknown as { yunaShell: unknown }).yunaShell = shell;
}

// info 触发一条流式事件
function emit(payload: unknown): void {
  act(() => {
    listeners.forEach((listener) => listener(payload));
  });
}

// info 读取 chat:send 载荷
function sentPayload(): Record<string, unknown> {
  const call = shell.invoke.mock.calls.find(([channel]) => channel === 'chat:send');
  if (!call) {
    throw new Error('chat:send 未触发');
  }
  return call[1] as Record<string, unknown>;
}

// info 读取调用通道序列
function channels(): string[] {
  return shell.invoke.mock.calls.map(([channel]) => channel);
}

// info 测试用翻译函数：建会失败给出可读文案
const T = (key: string): string =>
  key === 'app.chatSendFailed' ? '无法开始对话，请重试。' : key;

// info 渲染 hook 并等首轮线程刷新落地，避免跨 act 的状态更新告警
async function renderChatHook(tabInfo: EdgeTabInfo | null, t: (key: string) => string = T) {
  const rendered = renderHook(() => useEdgeYunaChat({ tabInfo, t }));
  await act(async () => undefined);
  return rendered;
}

describe('useEdgeYunaChat', () => {
  beforeEach(() => {
    embeddedChatState.streaming = '';
    embeddedChatState.thinking = '';
    embeddedChatState.awaitingReply = false;
    embeddedChatState.streamingThreadId = null;
    embeddedChatState.thoughtSeconds = {};
    embeddedChatState.threads = [{ id: 't1', title: '会话一' }];
    embeddedChatState.currentId = 't1';
    embeddedChatState.messages = [];
    embeddedChatState.messagesThreadId = 't1';
    embeddedChatState.toolApproval = null;
    embeddedChatState.lastTurnUsage = null;
    failCreate = false;
    installShell();
  });

  it('发送时携带 browser 信封与当前标签页上下文', async () => {
    const { result } = await renderChatHook(TAB);

    await act(async () => {
      await result.current.source.sendMessage('你好', 'model-1');
    });

    expect(sentPayload()).toEqual({
      threadId: 't1',
      text: '你好',
      mode: 'agent',
      modelId: 'model-1',
      streamNonce: expect.any(Number),
      featureType: 'browser',
      featureContext: { browserTab: { url: TAB.url, title: TAB.title } },
    });
  });

  it('截图随 browser 信封一次性附加，发送后清空', async () => {
    const captureScreenshot = jest.fn(async () => ({
      success: true as const,
      dataUrl: 'data:image/png;base64,AAAA',
      rawBuffer: new Uint8Array(),
      width: 320,
      height: 200,
    }));
    const webViewRef = { captureScreenshot } as unknown as EdgeWebViewRef;
    const { result } = renderHook(() =>
      useEdgeYunaChat({ tabInfo: TAB, t: T, getWebViewRef: () => webViewRef }),
    );
    await act(async () => undefined);

    await act(async () => {
      await result.current.screenshot.capture();
    });
    expect(result.current.screenshot.screenshotId).toBe(SHOT);

    await act(async () => {
      await result.current.source.sendMessage('看看截图');
    });
    expect(sentPayload().featureContext).toEqual({
      browserTab: { url: TAB.url, title: TAB.title },
      screenshotId: SHOT,
    });
    expect(result.current.screenshot.screenshotId).toBeNull();

    // info 第二次发送不再携带截图（一次性附加）
    await act(async () => {
      await result.current.source.sendMessage('再次发送');
    });
    const sends = shell.invoke.mock.calls
      .filter(([channel]) => channel === 'chat:send')
      .map(([, payload]) => payload as Record<string, unknown>);
    expect(sends.at(-1)?.featureContext).toEqual({
      browserTab: { url: TAB.url, title: TAB.title },
    });
  });

  it('结构化片段随 chat:send 透传 parts 与知识库 id（browser 信封不丢字段）', async () => {
    const { result } = await renderChatHook(TAB);

    await act(async () => {
      await result.current.source.sendMessage(
        '请结合 总结',
        'model-1',
        STRUCTURED_SEND_SEGMENTS,
      );
    });

    const payload = sentPayload();
    expect(payload.featureType).toBe('browser');
    expect(payload.featureContext).toEqual({ browserTab: { url: TAB.url, title: TAB.title } });
    expect(payload.parts).toEqual([
      { kind: 'text', text: '请结合' },
      { kind: 'knowledge_base_ref', baseId: 12, name: '产品库' },
      { kind: 'file_ref', relPath: 'docs/spec.md', label: '规格说明' },
      {
        kind: 'image_ref',
        relPath: 'assets/shot.png',
        mimeType: 'image/png',
        sizeBytes: 1024,
        width: 320,
        height: 200,
        sha256: 'sha-fixture',
      },
      { kind: 'knowledge_item_ref', itemId: 'item-9', baseId: 12, name: '接口文档' },
      { kind: 'text', text: '总结' },
    ]);
    expect(payload.knowledgeBaseIds).toEqual(STRUCTURED_BASE_IDS);
    expect(payload.knowledgeItemIds).toEqual(STRUCTURED_ITEM_IDS);
  });

  it('无当前标签时省略 featureContext', async () => {
    const { result } = await renderChatHook(null);

    await act(async () => {
      await result.current.source.sendMessage('你好');
    });

    const payload = sentPayload();
    expect(payload.featureType).toBe('browser');
    expect(payload).not.toHaveProperty('featureContext');
  });

  it('发送时读取最新标签页，切换标签后使用新上下文', async () => {
    const { result, rerender } = renderHook(
      ({ tabInfo }: { tabInfo: EdgeTabInfo | null }) => useEdgeYunaChat({ tabInfo, t: T }),
      { initialProps: { tabInfo: TAB } },
    );
    await act(async () => undefined);
    rerender({
      tabInfo: { id: 'tab-2', title: '新页面', url: 'https://example.com/b' },
    });

    await act(async () => {
      await result.current.source.sendMessage('切换标签');
    });

    expect(sentPayload().featureContext).toEqual({
      browserTab: { url: 'https://example.com/b', title: '新页面' },
    });
  });

  it('无会话时先自动建会再发送', async () => {
    embeddedChatState.threads = [];
    embeddedChatState.currentId = null;
    const { result } = await renderChatHook(TAB);

    await act(async () => {
      await result.current.source.sendMessage('首问');
    });

    const called = channels();
    expect(called).toContain('threads:create');
    expect(called.indexOf('threads:create')).toBeLessThan(called.indexOf('chat:send'));
    expect(sentPayload().threadId).toBe('t2');
    expect(result.current.native.currentId).toBe('t2');
  });

  it('建会失败时给出可读的本地化错误且不发送', async () => {
    embeddedChatState.threads = [];
    embeddedChatState.currentId = null;
    failCreate = true;
    const localizedT = (key: string): string =>
      key === 'app.chatSendFailed' ? '建会失败-本地化文案' : key;
    const { result } = await renderChatHook(TAB, localizedT);

    await act(async () => {
      await result.current.source.sendMessage('首问');
    });

    expect(channels()).not.toContain('chat:send');
    const content = result.current.native.persistedMessages.at(-1)?.content;
    expect(content).toBe('建会失败-本地化文案');
    expect(content).not.toBe('app.chatSendFailed');
  });

  it('delta 驱动流式态，done 落库并释放等待态', async () => {
    const { result } = await renderChatHook(TAB);

    await act(async () => {
      await result.current.source.sendMessage('你好');
    });
    expect(result.current.native.awaitingReply).toBe(true);

    emit({ type: 'delta', threadId: 't1', text: '片段' });
    expect(embeddedChatState.streaming).toBe('片段');

    emit({ type: 'done', threadId: 't1', text: '回答' });
    expect(result.current.native.awaitingReply).toBe(false);
    expect(result.current.native.persistedMessages.at(-1)?.content).toBe('回答');
  });

  it('tool_approval_request 展示审批卡并回写决策', async () => {
    const { result } = await renderChatHook(TAB);

    emit({ type: 'tool_approval_request', threadId: 't1', approvalId: 'a1', toolName: 'Bash' });
    expect(result.current.native.toolApprovalRequest).toEqual({
      approvalId: 'a1',
      toolName: 'Bash',
    });

    await act(async () => {
      await result.current.native.respondToolApproval(true);
    });
    expect(shell.invoke).toHaveBeenCalledWith('agent:toolApprovalRespond', {
      approvalId: 'a1',
      approved: true,
    });
    expect(result.current.native.toolApprovalRequest).toBeNull();
  });

  it('线程模型写入原生运行态，改写模型写线程覆盖并跟随目标线程', async () => {
    embeddedChatState.threads = [
      { id: 't1', title: '会话一', modelId: 'thread-model-a' },
      { id: 't2', title: '会话二', modelId: 'thread-model-b' },
    ];
    embeddedChatState.currentId = 't1';
    const { result } = await renderChatHook(TAB);

    expect(result.current.native.currentThreadModelId).toBe('thread-model-a');

    await act(async () => {
      await result.current.native.setCurrentThreadModelId?.('thread-model-c');
    });
    expect(shell.invoke).toHaveBeenCalledWith('threads:setModelId', 't1', 'thread-model-c');
    expect(result.current.native.currentThreadModelId).toBe('thread-model-c');

    await act(async () => {
      await result.current.source.selectSession?.('t2');
    });
    expect(result.current.native.currentThreadModelId).toBe('thread-model-b');

    await act(async () => {
      await result.current.source.sendMessage('切换后发送');
    });
    expect(sentPayload().modelId).toBe('thread-model-b');
  });

  it('失败轮重试沿用发送路径并携带当前标签', async () => {
    embeddedChatState.messages = [
      { role: 'user', content: '重试问题' },
      { role: 'assistant', content: '' },
    ];
    embeddedChatState.messagesThreadId = 't1';
    const { result } = await renderChatHook(TAB);

    await act(async () => {
      result.current.native.onRetryFailedAssistant?.(1);
      await Promise.resolve();
    });

    expect(sentPayload().text).toBe('重试问题');
    expect(sentPayload().featureContext).toEqual({
      browserTab: { url: TAB.url, title: TAB.title },
    });
  });

  it('停止生成走 chat:abort 并传递当前线程', async () => {
    const { result } = await renderChatHook(TAB);

    await act(async () => {
      await result.current.source.sendMessage('你好');
    });

    await act(async () => {
      await result.current.source.stopGeneration?.();
    });

    expect(shell.invoke).toHaveBeenCalledWith('chat:abort', 't1');
  });

  it('切换会话加载目标线程消息并更新活动会话', async () => {
    embeddedChatState.threads = [
      { id: 't1', title: '会话一' },
      { id: 't2', title: '会话二' },
    ];
    embeddedChatState.currentId = 't1';
    embeddedChatState.messages = [{ role: 'user', content: '会话一消息' }];
    embeddedChatState.messagesThreadId = 't1';
    const { result } = await renderChatHook(TAB);

    embeddedChatState.messages = [{ role: 'user', content: '会话二消息' }];

    await act(async () => {
      await result.current.source.selectSession?.('t2');
    });

    expect(shell.invoke).toHaveBeenCalledWith('threads:select', 't2');
    expect(result.current.source.activeSessionId).toBe('t2');
    expect(result.current.native.persistedMessages.at(-1)?.content).toBe('会话二消息');
  });

  it('项目切换后新建会话使用新项目根作为工作区', async () => {
    const { result, rerender } = renderHook(
      ({ cwd }: { cwd: string }) => useEdgeYunaChat({ tabInfo: TAB, cwd, t: T }),
      { initialProps: { cwd: '/workspace/project-a' } },
    );
    await act(async () => undefined);

    rerender({ cwd: '/workspace/project-b' });

    await act(async () => {
      await result.current.source.createSession?.();
    });

    const createCall = shell.invoke.mock.calls.find(
      ([channel]) => channel === 'threads:create',
    );
    expect(createCall?.[1]).toBe('/workspace/project-b');
  });

  it('交互门无 UI 时给出可见降级并终止本轮', async () => {
    const { result } = await renderChatHook(TAB);

    emit({ type: 'cfg_approval_request', threadId: 't1', approvalId: 'c1' });

    expect(shell.invoke).toHaveBeenCalledWith('chat:abort', 't1');
    expect(result.current.native.persistedMessages.at(-1)?.content).toContain('IDE 窗口');
  });
});
