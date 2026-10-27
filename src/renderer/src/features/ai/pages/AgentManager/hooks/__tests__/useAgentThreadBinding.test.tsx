// info AgentManager 线程绑定测试：每 Agent 一个 yuna 线程、无会话延迟建会、切换线程
import { act, renderHook, waitFor } from '@testing-library/react';
import { embeddedChatState } from '../../../../yunaPanel/__tests__/helpers/embeddedChatStore';

// info panelEntry 闭包含 import.meta.env，使用契约同形桩
jest.mock(
  '../../../../../../../packages/ide/src/features/yuna/panelEntry',
  () => jest.requireActual('../../../../yunaPanel/__tests__/helpers/embeddedChatPanelEntry'),
);

import { useAgentThreadBinding } from '../useAgentThreadBinding';
import { AGENT_THREAD_MAP_STORAGE_KEY } from '../../utils/agentThreadBinding';

// info 假壳调用签名
type InvokeCall = [string, ...unknown[]];

// info 当前假壳
let invoke: jest.Mock<Promise<unknown>, InvokeCall>;
// info 线程列表（模拟主进程返回）
let threadRows: Array<{ id: string; title: string }>;
// info 建会失败开关
let failList = false;

// info 安装假壳
function installShell(): void {
  invoke = jest.fn(async (channel: string, ...args: unknown[]) => {
    if (channel === 'threads:listLight') {
      if (failList) {
        throw new Error('list failed');
      }
      return { threads: threadRows };
    }
    if (channel === 'threads:messages') {
      return { ok: true, messages: [{ role: 'user', content: `history-${String(args[0])}` }] };
    }
    if (channel === 'threads:create') {
      threadRows = [{ id: 'created-1', title: '新会话' }, ...threadRows];
      return { id: 'created-1' };
    }
    return { ok: true };
  });
  (window as unknown as { yunaShell: unknown }).yunaShell = { invoke };
}

// info 读取 localStorage 绑定表
function readMap(): Record<string, string> {
  const raw = window.localStorage.getItem(AGENT_THREAD_MAP_STORAGE_KEY);
  return raw ? (JSON.parse(raw) as Record<string, string>) : {};
}

describe('useAgentThreadBinding', () => {
  beforeEach(() => {
    window.localStorage.clear();
    threadRows = [];
    failList = false;
    embeddedChatState.threads = [];
    embeddedChatState.currentId = null;
    embeddedChatState.messages = [];
    embeddedChatState.messagesThreadId = null;
    installShell();
  });

  it('已有绑定且线程存在时选中并加载该线程', async () => {
    threadRows = [{ id: 't-a', title: 'A' }];
    window.localStorage.setItem(
      AGENT_THREAD_MAP_STORAGE_KEY,
      JSON.stringify({ 'agent-a': 't-a' }),
    );
    const resetStreamingSession = jest.fn();

    const { result } = renderHook(() =>
      useAgentThreadBinding({
        shell: window.yunaShell,
        agentId: 'agent-a',
        resetStreamingSession,
      }),
    );

    await waitFor(() => expect(result.current.phase).toBe('ready'));
    expect(invoke).toHaveBeenCalledWith('threads:select', 't-a');
    expect(invoke).toHaveBeenCalledWith('threads:messages', 't-a');
    expect(result.current.threads.currentId).toBe('t-a');
    expect(result.current.threads.messages.at(0)?.content).toBe('history-t-a');
    expect(resetStreamingSession).toHaveBeenCalled();
  });

  it('无绑定时不提前建会，首次发送再建会并写入绑定', async () => {
    const resetStreamingSession = jest.fn();
    const { result } = renderHook(() =>
      useAgentThreadBinding({
        shell: window.yunaShell,
        agentId: 'agent-a',
        resetStreamingSession,
      }),
    );

    await waitFor(() => expect(result.current.phase).toBe('ready'));
    expect(result.current.threads.currentId).toBeNull();
    expect(invoke).not.toHaveBeenCalledWith('threads:create');

    let threadId: string | null = null;
    await act(async () => {
      threadId = await result.current.ensureThread();
    });

    expect(threadId).toBe('created-1');
    expect(readMap()['agent-a']).toBe('created-1');
    expect(invoke).toHaveBeenCalledWith('threads:select', 'created-1');
  });

  it('绑定线程已失效时重新建会并覆盖绑定', async () => {
    threadRows = [{ id: 't-other', title: '其它' }];
    window.localStorage.setItem(
      AGENT_THREAD_MAP_STORAGE_KEY,
      JSON.stringify({ 'agent-a': 't-gone' }),
    );
    const resetStreamingSession = jest.fn();
    const { result } = renderHook(() =>
      useAgentThreadBinding({
        shell: window.yunaShell,
        agentId: 'agent-a',
        resetStreamingSession,
      }),
    );

    await waitFor(() => expect(result.current.phase).toBe('ready'));
    expect(result.current.threads.currentId).toBeNull();

    await act(async () => {
      await result.current.ensureThread();
    });
    expect(readMap()['agent-a']).toBe('created-1');
  });

  it('切换 Agent 时切到对应线程并加载各自历史', async () => {
    threadRows = [
      { id: 't-a', title: 'A' },
      { id: 't-b', title: 'B' },
    ];
    window.localStorage.setItem(
      AGENT_THREAD_MAP_STORAGE_KEY,
      JSON.stringify({ 'agent-a': 't-a', 'agent-b': 't-b' }),
    );
    const resetStreamingSession = jest.fn();
    const { result, rerender } = renderHook(
      ({ agentId }: { agentId: string }) =>
        useAgentThreadBinding({
          shell: window.yunaShell,
          agentId,
          resetStreamingSession,
        }),
      { initialProps: { agentId: 'agent-a' } },
    );

    await waitFor(() => expect(result.current.threads.currentId).toBe('t-a'));

    rerender({ agentId: 'agent-b' });

    await waitFor(() => expect(result.current.threads.currentId).toBe('t-b'));
    expect(invoke).toHaveBeenCalledWith('threads:select', 't-b');
    expect(result.current.threads.messages.at(0)?.content).toBe('history-t-b');
  });

  it('线程列表读取失败时进入错误态，重试后恢复', async () => {
    failList = true;
    const resetStreamingSession = jest.fn();
    const { result } = renderHook(() =>
      useAgentThreadBinding({
        shell: window.yunaShell,
        agentId: 'agent-a',
        resetStreamingSession,
      }),
    );

    await waitFor(() => expect(result.current.phase).toBe('error'));

    failList = false;
    await act(async () => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.phase).toBe('ready'));
  });
});
