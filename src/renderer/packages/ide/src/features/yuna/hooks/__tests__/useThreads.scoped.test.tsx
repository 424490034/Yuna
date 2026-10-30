// info useThreads 显式工作区作用域：抽屉列表/焦点与窗口根隔离
// info devEnv 依赖 import.meta，Jest（CJS）不可解析，直接置为关闭
jest.mock('../../components/panel/devEnv', () => ({ isDevEnv: false }));
jest.mock('../../utils/debugLog', () => ({ debugLog: () => undefined }));

import { renderHook, act } from '@testing-library/react';
import { useThreads } from '../useThreads';

// info 构造最小平台壳：记录调用通道与参数
function createShell(threads: Array<{ id: string; title: string; updatedAt: number }>) {
  // info 通道调用记录
  const invoke = jest.fn(async (channel: string) => {
    if (channel === 'threads:listLightScoped' || channel === 'threads:listDetailsScoped') {
      return { ok: true, threads };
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
});
