// info 真实 yuna hook 集成测试：自动建会、真实 chat:send 载荷（agent 模式 + 信封）、流式订阅落库
import { act, renderHook, waitFor } from '@testing-library/react';
import { streamingStore } from '../../../../../packages/ide/src/features/yuna/panelEntry';

/*
 * 核心发送/流式/订阅取真实实现；线程 hook 仅替换为同契约状态桩
 * （真实 useThreads 含 import.meta.env，ts-jest CJS 无法解析）。
 */
jest.mock('../../../../../packages/ide/src/features/yuna/panelEntry', () => {
  // info 真实流式 hook
  const streaming = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/hooks/useStreamingChat')
  >('../../../../../packages/ide/src/features/yuna/hooks/useStreamingChat');
  // info 真实流式仓库
  const store = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/utils/streamingStore')
  >('../../../../../packages/ide/src/features/yuna/utils/streamingStore');
  // info 线程状态桩（import.meta 阻塞，仅替换此 hook）
  const threadsStub = jest.requireActual<
    typeof import('./helpers/embeddedChatHooks')
  >('./helpers/embeddedChatHooks');
  return {
    useStreamingChat: streaming.useStreamingChat,
    useStreamingChatControls: streaming.useStreamingChatControls,
    useStreamingChatSubscription: streaming.useStreamingChatSubscription,
    useThreads: threadsStub.useThreads,
    streamingStore: store.streamingStore,
    installPlatformYunaShell: () => undefined,
  };
});

// info 模型桥桩
jest.mock('../modelBridge', () => ({ readSelectedModelId: () => 'model-int' }));

import { useYunaEmbeddedChat } from '../useYunaEmbeddedChat';
import { embeddedChatState } from './helpers/embeddedChatStore';

// info 事件监听
type ShellListener = (payload: unknown) => void;
// info 假壳状态
interface ShellState {
  // info 是否已建会
  created: boolean;
  // info 是否已完成一轮
  done: boolean;
  // info 事件监听
  listeners: Set<ShellListener>;
  // info invoke 记录
  invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]>;
}
// info 当前壳状态
let shellState: ShellState;

// info 安装假壳到 window
function installShell(): void {
  shellState = {
    created: false,
    done: false,
    listeners: new Set<ShellListener>(),
    invoke: jest.fn(async (channel: string) => {
      if (channel === 'threads:listLight' || channel === 'threads:listLightScoped') {
        return shellState.created
          ? { threads: [{ id: 't-real', title: '真实会话' }], currentId: 't-real' }
          : { threads: [], currentId: null };
      }
      if (channel === 'threads:create' || channel === 'threads:createScoped') {
        shellState.created = true;
        return { ok: true, id: 't-real', title: '真实会话' };
      }
      if (channel === 'threads:messages') {
        return {
          ok: true,
          messages: shellState.done
            ? [
                { role: 'user', content: 'hello' },
                { role: 'assistant', content: '真实回复' },
              ]
            : [],
        };
      }
      if (channel === 'agent:getSession') {
        return { ok: true, session: null };
      }
      return { ok: true };
    }),
  };
  (window as unknown as { yunaShell: unknown }).yunaShell = {
    invoke: shellState.invoke,
    subscribeChat: (listener: ShellListener) => {
      shellState.listeners.add(listener);
      return () => shellState.listeners.delete(listener);
    },
  };
}

// info 触发流式事件
function emit(payload: unknown): void {
  act(() => {
    shellState.listeners.forEach((listener) => listener(payload));
  });
}

// info 读取 chat:send 载荷
function lastChatPayload(): Record<string, unknown> {
  const call = shellState.invoke.mock.calls.find(([channel]) => channel === 'chat:send');
  if (!call) {
    throw new Error('chat:send 未被调用');
  }
  return call[1] as Record<string, unknown>;
}

describe('useYunaEmbeddedChat 真实 hook 集成', () => {
  beforeEach(() => {
    embeddedChatState.threads = [];
    embeddedChatState.currentId = null;
    embeddedChatState.messages = [];
    embeddedChatState.messagesThreadId = null;
    streamingStore.setStreaming('');
    streamingStore.flush();
    installShell();
  });

  it('无会话发送自动建会，真实 payload 为 agent 模式 + 终端信封，流式 delta/done 驱动面板', async () => {
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({
        mode: 'resident',
        cwd: 'D:/work/demo',
        getTerminalSnapshot: () => 'snap',
        sessionKey: 'term-int',
        t: (key: string) => key,
      }),
    );

    await act(async () => {
      result.current.source.sendMessage('hello', 'model-int');
    });

    // info 自动建会先于发送
    const channels = shellState.invoke.mock.calls.map(([channel]) => channel);
    expect(channels).toContain('threads:createScoped');
    expect(channels.indexOf('threads:createScoped')).toBeLessThan(channels.indexOf('chat:send'));

    // info 真实 hook 发出的载荷：agent 模式 + 终端信封
    const payload = lastChatPayload();
    expect(payload.mode).toBe('agent');
    expect(payload.threadId).toBe('t-real');
    expect(payload.featureType).toBe('terminal');
    expect(payload.featureContext).toEqual({
      mode: 'resident',
      terminalSnapshot: 'snap',
      cwd: 'D:/work/demo',
      sessionKey: 'term-int',
    });

    await waitFor(() => expect(result.current.native.currentId).toBe('t-real'));

    // info delta 进入真实流式仓库
    emit({ type: 'delta', threadId: 't-real', text: '流式', streamNonce: payload.streamNonce });
    await waitFor(() => expect(streamingStore.getStreaming()).toBe('流式'));

    // info done 收尾落库
    shellState.done = true;
    emit({ type: 'done', threadId: 't-real', text: '真实回复', streamNonce: payload.streamNonce });
    await waitFor(() =>
      expect(result.current.native.persistedMessages.at(-1)?.content).toBe('真实回复'),
    );
    expect(result.current.native.awaitingReply).toBe(false);
  });
});
