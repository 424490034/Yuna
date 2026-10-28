// info OperatingFloor 线程动作测试：建会/切换/重命名/删除参数、二次确认与并发防重
import { act, renderHook } from '@testing-library/react';
import type { YunaEmbeddedThreadsApi } from '../../../yunaPanel/useYunaEmbeddedThreads';
import {
  OPERATING_FLOOR_DELETE_CONFIRM_MS,
  useOperatingFloorThreadActions,
} from '../hooks/useOperatingFloorThreadActions';
import type {
  OperatingFloorDeleteOutcome,
  OperatingFloorYunaShell,
} from '../types';

// info 线程 API 桩
interface ThreadsApiStub {
  // info 供 hook 使用的线程 API
  api: YunaEmbeddedThreadsApi;
  // info 切换线程调用记录
  selectThread: jest.Mock<Promise<void>, [string]>;
  // info 刷新列表调用记录
  refreshThreads: jest.Mock<Promise<unknown>, []>;
}

// info 构造线程 API 桩
function createThreadsApiStub(): ThreadsApiStub {
  const selectThread = jest.fn<Promise<void>, [string]>(async () => undefined);
  const refreshThreads = jest.fn<Promise<unknown>, []>(async () => undefined);
  const api = {
    selectThread,
    threads: { refreshThreads },
  } as unknown as YunaEmbeddedThreadsApi;
  return { api, selectThread, refreshThreads };
}

// info 当前假壳调用
let invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]>;
// info 当前线程 API 桩
let threadsStub: ThreadsApiStub;

// info 构造只暴露 invoke 的平台壳
function createShell(): OperatingFloorYunaShell {
  return { invoke } as unknown as OperatingFloorYunaShell;
}

// info 渲染线程动作 hook
function renderActions(workspaceRoot: string | null = 'D:/scope') {
  return renderHook(() =>
    useOperatingFloorThreadActions({
      shell: createShell(),
      threadsApi: threadsStub.api,
      workspaceRoot,
    }),
  );
}

describe('useOperatingFloorThreadActions', () => {
  beforeEach(() => {
    invoke = jest.fn(async (channel: string) => {
      if (channel === 'threads:create') {
        return { ok: true, id: 'created-1' };
      }
      return { ok: true };
    });
    threadsStub = createThreadsApiStub();
  });

  it('全局新建：先建会后切换加载，且只发一次 threads:create', async () => {
    const { result } = renderActions();
    let threadId: string | null = null;

    await act(async () => {
      threadId = await result.current.createThread();
    });

    expect(threadId).toBe('created-1');
    expect(invoke).toHaveBeenCalledWith('threads:create');
    expect(invoke.mock.calls.filter(([channel]) => channel === 'threads:create')).toHaveLength(1);
    expect(threadsStub.selectThread).toHaveBeenCalledWith('created-1');
    expect(result.current.loading).toBe(false);
  });

  it('指定项目新建：项目路径去空白后透传，空白路径回落全局', async () => {
    const { result } = renderActions();

    await act(async () => {
      await result.current.createThread('  D:/proj  ');
    });
    expect(invoke).toHaveBeenCalledWith('threads:create', 'D:/proj');

    await act(async () => {
      await result.current.createThread('   ');
    });
    expect(invoke).toHaveBeenCalledWith('threads:create');
  });

  it('新建防重：并发调用共享同一次建会与结果', async () => {
    let resolveCreate: ((value: unknown) => void) | null = null;
    invoke.mockImplementation((channel: string) => {
      if (channel === 'threads:create') {
        return new Promise<unknown>((resolve) => {
          resolveCreate = resolve;
        });
      }
      return Promise.resolve({ ok: true });
    });
    const { result } = renderActions();

    const [first, second] = await act(async () => {
      const a = result.current.createThread();
      const b = result.current.createThread();
      expect(resolveCreate).not.toBeNull();
      resolveCreate!({ id: 'created-9' });
      return Promise.all([a, b]);
    });

    expect(first).toBe('created-9');
    expect(second).toBe('created-9');
    expect(invoke.mock.calls.filter(([channel]) => channel === 'threads:create')).toHaveLength(1);
  });

  it('切换线程：透传目标 id，失败进入错误态', async () => {
    const { result } = renderActions();

    await act(async () => {
      await result.current.selectThread('t-a');
    });
    expect(threadsStub.selectThread).toHaveBeenCalledWith('t-a');
    expect(result.current.error).toBeNull();

    threadsStub.selectThread.mockRejectedValueOnce(new Error('boom'));
    await act(async () => {
      await result.current.selectThread('t-b');
    });
    expect(result.current.error).toBe('select-failed');
    expect(result.current.loading).toBe(false);
  });

  it('重命名：标题去空白并透传项目作用域，成功后刷新列表', async () => {
    const { result } = renderActions();
    let ok = false;

    await act(async () => {
      ok = await result.current.renameThread('t-a', '  新标题  ');
    });
    expect(ok).toBe(true);
    expect(invoke).toHaveBeenCalledWith('threads:rename', 't-a', '新标题', 'D:/scope');
    expect(threadsStub.refreshThreads).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.renameThread('t-a', '标题', 'D:/other');
    });
    expect(invoke).toHaveBeenCalledWith('threads:rename', 't-a', '标题', 'D:/other');
  });

  it('重命名：空白标题拒绝且不发起请求', async () => {
    const { result } = renderActions();
    let ok = true;

    await act(async () => {
      ok = await result.current.renameThread('t-a', '   ');
    });

    expect(ok).toBe(false);
    expect(result.current.error).toBe('invalid-title');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('删除：首次进入二次确认，再次调用才透传删除参数', async () => {
    const { result } = renderActions();
    let outcome: OperatingFloorDeleteOutcome = 'failed';

    await act(async () => {
      outcome = await result.current.deleteThread('t-a');
    });
    expect(outcome).toBe('armed');
    expect(result.current.pendingDeleteId).toBe('t-a');
    expect(invoke).not.toHaveBeenCalledWith('threads:delete', 't-a', 'D:/scope');

    await act(async () => {
      outcome = await result.current.deleteThread('t-a');
    });
    expect(outcome).toBe('deleted');
    expect(invoke).toHaveBeenCalledWith('threads:delete', 't-a', 'D:/scope');
    expect(threadsStub.refreshThreads).toHaveBeenCalledTimes(1);
    expect(result.current.pendingDeleteId).toBeNull();
  });

  it('删除防重：同一帧连续两次调用只发一次删除请求', async () => {
    const { result } = renderActions();

    const [first, second] = await act(async () =>
      Promise.all([result.current.deleteThread('t-a'), result.current.deleteThread('t-a')]),
    );

    expect(first).toBe('armed');
    expect(second).toBe('deleted');
    expect(invoke.mock.calls.filter(([channel]) => channel === 'threads:delete')).toHaveLength(1);
  });

  it('删除：2.5s 内未再次确认则自动解除', async () => {
    jest.useFakeTimers();
    try {
      const { result } = renderActions();

      await act(async () => {
        await result.current.deleteThread('t-a');
      });
      expect(result.current.pendingDeleteId).toBe('t-a');

      act(() => {
        jest.advanceTimersByTime(OPERATING_FLOOR_DELETE_CONFIRM_MS);
      });
      expect(result.current.pendingDeleteId).toBeNull();

      let outcome: OperatingFloorDeleteOutcome = 'deleted';
      await act(async () => {
        outcome = await result.current.deleteThread('t-a');
      });
      expect(outcome).toBe('armed');
      expect(invoke).not.toHaveBeenCalledWith('threads:delete', 't-a', 'D:/scope');
    } finally {
      jest.useRealTimers();
    }
  });

  it('删除：主进程失败时进入错误态并结束加载', async () => {
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'threads:delete') {
        return Promise.reject(new Error('delete failed'));
      }
      return { ok: true };
    });
    const { result } = renderActions();

    await act(async () => {
      await result.current.deleteThread('t-a');
    });
    let outcome: OperatingFloorDeleteOutcome = 'deleted';
    await act(async () => {
      outcome = await result.current.deleteThread('t-a');
    });

    expect(outcome).toBe('failed');
    expect(result.current.error).toBe('delete-failed');
    expect(result.current.loading).toBe(false);
  });
});
