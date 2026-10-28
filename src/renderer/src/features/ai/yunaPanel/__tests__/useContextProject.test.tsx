// info 上下文项目绑定测试：四入口来源、无目录降级、切换 loading/失败与安全通道
import { act, renderHook, waitFor } from '@testing-library/react';
import { useContextProject } from '../useContextProject';

// info 假壳调用签名
type InvokeCall = [string, ...unknown[]];

// info 安装最小窗口壳（仅提供 invoke）
function installShell(
  handler: (channel: string, ...args: unknown[]) => Promise<unknown> | unknown,
): jest.Mock<Promise<unknown>, InvokeCall> {
  // info 记录调用的假 invoke
  const invoke = jest.fn(async (channel: string, ...args: unknown[]) =>
    handler(channel, ...args),
  );
  (window as unknown as { yunaShell: unknown }).yunaShell = { invoke };
  return invoke;
}

// info 卸载窗口壳
function clearShell(): void {
  Reflect.deleteProperty(window, 'yunaShell');
}

describe('useContextProject', () => {
  beforeEach(() => {
    clearShell();
  });

  afterEach(() => {
    clearShell();
  });

  it('终端入口优先使用 cwd，并取路径末段作为标签', () => {
    const { result } = renderHook(() =>
      useContextProject({
        kind: 'terminal',
        cwd: 'D:/work/app',
        workspacePath: 'D:/work/fallback',
      }),
    );

    expect(result.current.projectPath).toBe('D:/work/app');
    expect(result.current.projectLabel).toBe('app');
  });

  it('壁纸入口使用已配置目录', () => {
    const { result } = renderHook(() =>
      useContextProject({ kind: 'wallpaper', workspacePath: 'D:\\media\\nature' }),
    );

    expect(result.current.projectPath).toBe('D:\\media\\nature');
    expect(result.current.projectLabel).toBe('nature');
  });

  it('Edge 入口使用当前工作区，无工作区时用标签页主机名解释来源', () => {
    const withWorkspace = renderHook(() =>
      useContextProject({ kind: 'edge', workspacePath: 'D:/work/site' }),
    );
    expect(withWorkspace.result.current.projectPath).toBe('D:/work/site');
    expect(withWorkspace.result.current.projectLabel).toBe('site');
    withWorkspace.unmount();

    const withoutWorkspace = renderHook(() =>
      useContextProject({
        kind: 'edge',
        tabInfo: { url: 'https://example.com/docs/page', title: '示例页面' },
      }),
    );
    expect(withoutWorkspace.result.current.projectPath).toBeNull();
    expect(withoutWorkspace.result.current.projectLabel).toBe('example.com');
  });

  it('Agent 入口使用绑定的 workspace', () => {
    const { result } = renderHook(() =>
      useContextProject({ kind: 'agent', workspacePath: 'D:/work/agent-space' }),
    );

    expect(result.current.projectPath).toBe('D:/work/agent-space');
    expect(result.current.projectLabel).toBe('agent-space');
  });

  it('非终端入口缺少显式目录时读取当前工作区根（只读查询）', async () => {
    const invoke = installShell((channel) =>
      channel === 'workspace:get' ? { ok: true, root: 'D:/work/current' } : { ok: true },
    );

    const { result } = renderHook(() => useContextProject({ kind: 'wallpaper' }));

    await waitFor(() => expect(result.current.projectPath).toBe('D:/work/current'));
    expect(result.current.projectLabel).toBe('current');
    expect(invoke).toHaveBeenCalledWith('workspace:get');
  });

  it('无目录时安全降级，切换失败可见且不调用 openPath', async () => {
    const { result } = renderHook(() => useContextProject({ kind: 'terminal' }));

    expect(result.current.projectPath).toBeNull();
    expect(result.current.projectLabel).toBeNull();

    await act(async () => {
      await result.current.selectProject();
    });

    expect(result.current.projectBusy).toBe(false);
    expect(result.current.error).toContain('窗口桥未就绪');
  });

  it('切换项目期间 loading，成功后更新路径且不调用 workspace:openPath', async () => {
    // info 挂起的目录选择结果
    let resolvePick: (value: unknown) => void = () => undefined;
    const pending = new Promise<unknown>((resolve) => {
      resolvePick = resolve;
    });
    const invoke = installShell((channel) => {
      if (channel === 'workspace:pickFolder') {
        return pending;
      }
      return { ok: true };
    });

    const { result } = renderHook(() =>
      useContextProject({ kind: 'wallpaper' }),
    );

    act(() => {
      void result.current.selectProject();
    });

    await waitFor(() => expect(result.current.projectBusy).toBe(true));

    await act(async () => {
      resolvePick({ ok: true, path: 'D:/work/new-project' });
      await pending;
    });

    await waitFor(() => expect(result.current.projectPath).toBe('D:/work/new-project'));
    expect(result.current.projectLabel).toBe('new-project');
    expect(result.current.projectBusy).toBe(false);
    expect(result.current.error).toBeNull();
    // info 通道约束：只拉起目录选择，不挂载全局工作区
    const channels = invoke.mock.calls.map(([channel]) => channel);
    expect(channels).toContain('workspace:pickFolder');
    expect(channels).not.toContain('workspace:openPath');
  });

  it('切换失败时展示可见错误并恢复忙碌态', async () => {
    installShell(async () => {
      throw new Error('pick failed');
    });

    const { result } = renderHook(() => useContextProject({ kind: 'terminal' }));

    await act(async () => {
      await result.current.selectProject();
    });

    expect(result.current.projectBusy).toBe(false);
    expect(result.current.error).toBe('切换项目失败，请重试');
  });

  it('用户取消选择时保持原项目且不提示错误', async () => {
    installShell(() => ({ ok: false, canceled: true }));

    const { result } = renderHook(() =>
      useContextProject({ kind: 'terminal', cwd: 'D:/work/app' }),
    );

    await act(async () => {
      await result.current.selectProject();
    });

    expect(result.current.projectPath).toBe('D:/work/app');
    expect(result.current.error).toBeNull();
  });

  it('来源上下文变化时清除手动选择，恢复终端 cwd 优先', async () => {
    installShell(() => ({ ok: true, path: 'D:/work/manual' }));

    const { result, rerender } = renderHook(
      ({ cwd }: { cwd: string }) =>
        useContextProject({ kind: 'terminal', cwd }),
      { initialProps: { cwd: 'D:/work/first' } },
    );

    await act(async () => {
      await result.current.selectProject();
    });
    expect(result.current.projectPath).toBe('D:/work/manual');

    rerender({ cwd: 'D:/work/second' });

    await waitFor(() => expect(result.current.projectPath).toBe('D:/work/second'));
  });
});
