// info OperatingFloor 聊天数据层测试：安装平台壳、返回线程/数据源/原生运行态、app 信封发送
import { act, renderHook, waitFor } from '@testing-library/react';
import { embeddedChatState } from '../../../yunaPanel/__tests__/helpers/embeddedChatStore';

// info panelEntry 闭包含 import.meta.env，使用契约同形桩
jest.mock(
  '../../../../../../packages/ide/src/features/yuna/panelEntry',
  () => jest.requireActual('../../../yunaPanel/__tests__/helpers/embeddedChatPanelEntry'),
);
// info 模型桥桩：固定默认模型 id
jest.mock('../../../yunaPanel/modelBridge', () => ({ readSelectedModelId: () => 'model-default' }));

import { useOperatingFloorChat } from '../hooks/useOperatingFloorChat';

// info 假壳调用
let invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]>;
// info 流式事件监听集合
let listeners: Set<(payload: unknown) => void>;

// info 安装带事件订阅的假壳
function installShell(): void {
  listeners = new Set();
  invoke = jest.fn(async (channel: string) => {
    if (channel === 'threads:listLight') {
      return { threads: embeddedChatState.threads, currentId: embeddedChatState.currentId };
    }
    if (channel === 'threads:messages') {
      return { ok: true, messages: [] };
    }
    if (channel === 'threads:select' || channel === 'chat:send' || channel === 'chat:abort') {
      return { ok: true };
    }
    return {};
  });
  (window as unknown as { yunaShell: unknown }).yunaShell = {
    invoke,
    subscribeChat: (listener: (payload: unknown) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// info 清空监听集合
function resetListeners(): void {
  listeners.clear();
}

describe('useOperatingFloorChat', () => {
  beforeEach(() => {
    embeddedChatState.threads = [{ id: 't1', title: '会话一' }];
    embeddedChatState.currentId = 't1';
    embeddedChatState.messages = [];
    embeddedChatState.messagesThreadId = 't1';
    embeddedChatState.awaitingReply = false;
    installShell();
  });

  afterEach(() => {
    resetListeners();
  });

  it('返回线程、数据源与原生运行态', async () => {
    const { result } = renderHook(() =>
      useOperatingFloorChat({ t: (key) => key, workspaceRoot: 'D:/proj' }),
    );

    await waitFor(() => expect(result.current.threadsApi.threads.currentId).toBe('t1'));

    expect(result.current.shell).toBe(window.yunaShell);
    expect(result.current.source.activeSessionId).toBe('t1');
    expect(result.current.native.currentId).toBe('t1');
    expect(result.current.native.persistedMessages).toEqual([]);
  });

  it('发送携带 app 信封与当前线程', async () => {
    const { result } = renderHook(() => useOperatingFloorChat({ t: (key) => key }));

    await waitFor(() => expect(result.current.threadsApi.threads.currentId).toBe('t1'));

    await act(async () => {
      await result.current.source.sendMessage('hello', 'model-1');
    });

    const call = invoke.mock.calls.find(([channel]) => channel === 'chat:send');
    expect(call).toBeDefined();
    const payload = call?.[1] as Record<string, unknown>;
    expect(payload.threadId).toBe('t1');
    expect(payload.text).toBe('hello');
    expect(payload.modelId).toBe('model-1');
    expect(payload.featureType).toBe('app');
  });

  it('发送透传常驻知识库选择与按轮联网开关', async () => {
    const { result } = renderHook(() =>
      useOperatingFloorChat({
        t: (key) => key,
        selectedKnowledgeBaseIds: [12, 13],
        webSearch: true,
      }),
    );

    await waitFor(() => expect(result.current.threadsApi.threads.currentId).toBe('t1'));

    await act(async () => {
      await result.current.source.sendMessage('带知识库', 'model-1');
    });

    const call = invoke.mock.calls.find(([channel]) => channel === 'chat:send');
    const payload = call?.[1] as Record<string, unknown>;
    expect(payload.knowledgeBaseIds).toEqual([12, 13]);
    expect(payload.webSearch).toBe(true);
    expect(result.current.native.selectedKnowledgeBaseIds).toEqual([12, 13]);
  });

  it('联网开关显式关闭时按轮下发 false', async () => {
    const { result } = renderHook(() =>
      useOperatingFloorChat({ t: (key) => key, webSearch: false }),
    );

    await waitFor(() => expect(result.current.threadsApi.threads.currentId).toBe('t1'));

    await act(async () => {
      await result.current.source.sendMessage('不联网');
    });

    const call = invoke.mock.calls.find(([channel]) => channel === 'chat:send');
    const payload = call?.[1] as Record<string, unknown>;
    expect(payload.webSearch).toBe(false);
  });
});
