// info useThreads 显式工作区作用域：抽屉列表/焦点与窗口根隔离
// info devEnv 依赖 import.meta，Jest（CJS）不可解析，直接置为关闭
jest.mock('../../../../../../agent-chat/src/components/panel/devEnv', () => ({ isDevEnv: false }));
jest.mock('../../../../../../agent-chat/src/utils/debugLog', () => ({ debugLog: () => undefined }));

import { renderHook, act } from '@testing-library/react';
import { useThreads } from '../../../../../../agent-chat/src/hooks/useThreads';

// info 构造最小平台壳：记录调用通道与参数
function createShell(
  threads: Array<{ id: string; title: string; updatedAt: number }>,
  messages: Array<{ role: 'user' | 'assistant'; content: string; id?: string; status?: 'failed' | 'aborted' }> = [],
) {
  // info 通道调用记录
  const invoke = jest.fn(async (channel: string) => {
    if (channel === 'threads:listLightScoped' || channel === 'threads:listDetailsScoped') {
      return { ok: true, threads };
    }
    if (channel === 'threads:messages') {
      return { ok: true, messages };
    }
    return { ok: true };
  });
  return { invoke, subscribeChat: () => () => undefined };
}

// info 壳类型断言
function asShell(shell: ReturnType<typeof createShell>) {
  return shell as unknown as NonNullable<Window['yunaShell']>;
}

describe('useThreads 显式作用域', () => {
  it('按 scopeRoot 调用 scoped 列表且不写窗口焦点', async () => {
    const shell = createShell([{ id: 't1', title: 'Edge 会话', updatedAt: 1 }]);
    const { result } = renderHook(() =>
      useThreads(asShell(shell), { scopeRoot: 'D:/yuna-ai/edge' }),
    );

    await act(async () => {
      await result.current.refreshThreads();
    });

    expect(shell.invoke).toHaveBeenCalledWith('threads:listLightScoped', 'D:/yuna-ai/edge');
    expect(shell.invoke).toHaveBeenCalledWith(
      'threads:listDetailsScoped',
      'D:/yuna-ai/edge',
      expect.any(Array),
    );
    // info 不登记窗口焦点（四入口共享窗口，焦点本地维护）
    expect(shell.invoke).not.toHaveBeenCalledWith('threads:select', expect.anything());
    expect(result.current.currentId).toBe('t1');
  });

  it('作用域未解析时跳过请求，避免短暂串区', async () => {
    const shell = createShell([{ id: 't1', title: 'Other', updatedAt: 1 }]);
    const { result } = renderHook(() => useThreads(asShell(shell), { scopeRoot: '' }));

    await act(async () => {
      await result.current.refreshThreads();
    });

    expect(shell.invoke).not.toHaveBeenCalled();
    expect(result.current.currentId).toBeNull();
  });

  it('rAF 不触发时并发去重仍释放：后续 loadMessages 会重新发起 IPC', async () => {
    // info 窗口不可见时 rAF 可能永不回调：回读去重登记不能依赖绘制完成才释放
    const rafSpy = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0);
    jest.useFakeTimers();
    try {
      const shell = createShell([{ id: 't1', title: 'Edge 会话', updatedAt: 1 }]);
      const { result } = renderHook(() =>
        useThreads(asShell(shell), { scopeRoot: 'D:/yuna-ai/edge' }),
      );
      await act(async () => {
        await result.current.refreshThreads();
      });
      // info 第一次回读：IPC 完成后应释放并发登记（等绘制只是调用方观感）
      const first = result.current.loadMessages('t1');
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      // info 第二次回读必须重新发起 IPC，而不是复用首次未完成的 Promise
      const second = result.current.loadMessages('t1');
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      const messageCalls = shell.invoke.mock.calls.filter(([channel]) => channel === 'threads:messages');
      expect(messageCalls.length).toBeGreaterThanOrEqual(2);
      await act(async () => {
        jest.advanceTimersByTime(1_000);
        await first;
        await second;
      });
    } finally {
      jest.useRealTimers();
      rafSpy.mockRestore();
    }
  });

  it('乐观消息与落库消息渲染字段一致时仍回填落库 id（中止轮可内联重发）', async () => {
    const shell = createShell(
      [{ id: 't1', title: '中止会话', updatedAt: 1 }],
      [
        { role: 'user', content: 'hi', id: 'msg-u1' },
        { role: 'assistant', content: '已中止', id: 'msg-a1', status: 'aborted' },
      ],
    );
    const { result } = renderHook(() => useThreads(asShell(shell), { scopeRoot: 'D:/yuna-ai/edge' }));
    await act(async () => {
      await result.current.refreshThreads();
    });
    act(() => {
      result.current.setMessages([
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: '已中止', status: 'aborted' },
      ]);
      result.current.setMessagesThreadId('t1');
    });

    await act(async () => {
      await result.current.loadMessages('t1');
    });

    expect(result.current.messages[0]?.id).toBe('msg-u1');
    expect(result.current.messages[1]?.id).toBe('msg-a1');
  });

  it('保留本地终答时同步回填落库 id（不丢终答且恢复编辑锚点）', async () => {
    const shell = createShell(
      [{ id: 't1', title: '终答时序', updatedAt: 1 }],
      [{ role: 'user', content: 'hi', id: 'msg-u1' }],
    );
    const { result } = renderHook(() => useThreads(asShell(shell), { scopeRoot: 'D:/yuna-ai/edge' }));
    await act(async () => {
      await result.current.refreshThreads();
    });
    act(() => {
      result.current.setMessages([
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: '本地终答' },
      ]);
      result.current.setMessagesThreadId('t1');
    });

    await act(async () => {
      await result.current.loadMessages('t1', undefined, { preserveTrailingFinal: true });
    });

    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[0]?.id).toBe('msg-u1');
    expect(result.current.messages[1]?.content).toBe('本地终答');
  });
});
