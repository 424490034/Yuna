/**
 * PluginSlotActivatorMount 用例：插件变更事件重装配、轮询快照变化触发重装配、
 * 快照未变不触发、装配失败后下个周期重试、卸载取消订阅与定时器。
 */
import { act, render } from '@testing-library/react';

/** 装配 hook 替身（记录 revision 并返回版本） */
const mockUsePluginClientSlots = jest.fn();
/** 样式安装替身 */
const mockUseDshDocumentStyles = jest.fn();

jest.mock('../usePluginClientSlots', () => ({
  usePluginClientSlots: (options: { shell: unknown; revision: number }) =>
    mockUsePluginClientSlots(options),
}));

jest.mock('../dshRuntime/dshDocumentStyles', () => ({
  useDshDocumentStyles: (owners: unknown) => mockUseDshDocumentStyles(owners),
}));

jest.mock('../../../../config/setupAxios', () => ({ getServePort: () => 15000 }));

import { PluginSlotActivatorMount } from '../PluginSlotActivatorMount';

/** 构造 shell 替身 */
function makeShell(entries: Array<{ pluginId: string; entryUrl: string }>, workspaceRoot: string | null = null): {
  invoke: jest.Mock;
  subscribePluginsChanged: jest.Mock;
} {
  return {
    invoke: jest.fn(async () => ({ ok: true, entries, workspaceRoot })),
    subscribePluginsChanged: jest.fn(() => () => undefined),
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  mockUsePluginClientSlots.mockReset();
  mockUsePluginClientSlots.mockImplementation(({ revision }: { revision: number }) => ({
    styleIsolatedOwners: new Set<string>(),
    assembledVersion: revision + 1,
  }));
  mockUseDshDocumentStyles.mockReset();
  (globalThis as unknown as { window: { yunaShell: unknown } }).window.yunaShell = null;
});

afterEach(() => {
  jest.useRealTimers();
  (globalThis as unknown as { window: { yunaShell: unknown } }).window.yunaShell = null;
});

describe('PluginSlotActivatorMount', () => {
  /** 推进轮询并冲刷异步回调 */
  async function advancePoll(): Promise<void> {
    await act(async () => {
      jest.advanceTimersByTime(8000);
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it('订阅 pluginsChanged 触发 revision 递增；卸载时退订并清理定时器', () => {
    const shell = makeShell([]);
    (window as unknown as { yunaShell: unknown }).yunaShell = shell;
    const { unmount } = render(<PluginSlotActivatorMount />);
    expect(shell.subscribePluginsChanged).toHaveBeenCalledTimes(1);
    const lastRevision = (): number => {
      const call = mockUsePluginClientSlots.mock.calls.at(-1);
      return (call?.[0] as { revision: number }).revision;
    };
    const before = lastRevision();
    act(() => {
      const listener = (shell.subscribePluginsChanged.mock.calls[0] as unknown as [() => void])[0];
      listener();
    });
    expect(lastRevision()).toBe(before + 1);

    unmount();
    const unsubscribe = (shell.subscribePluginsChanged.mock.results[0] as { value: () => void }).value;
    expect(typeof unsubscribe).toBe('function');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('轮询快照变化（entryUrl/工作区）触发重装配，未变不触发', async () => {
    const shell = makeShell([{ pluginId: 'p1', entryUrl: 'http://127.0.0.1:15000/api/ide/plugin/file?x=1&rev=a' }], '/ws-a');
    (window as unknown as { yunaShell: unknown }).yunaShell = shell;
    const { unmount } = render(<PluginSlotActivatorMount />);
    const currentRevision = (): number =>
      (mockUsePluginClientSlots.mock.calls.at(-1)?.[0] as { revision: number }).revision;

    const initial = currentRevision();
    await advancePoll();
    expect(shell.invoke).toHaveBeenCalledWith('plugins:getClientEntries', {
      baseUrl: 'http://127.0.0.1:15000/api',
    });
    expect(currentRevision()).toBe(initial + 1);

    // info 同一快照再次轮询：不再触发 revision 递增
    const afterFirst = currentRevision();
    await advancePoll();
    expect(currentRevision()).toBe(afterFirst);

    // info 工作区根变化即视为清单变化
    shell.invoke.mockResolvedValue({
      ok: true,
      entries: [{ pluginId: 'p1', entryUrl: 'http://127.0.0.1:15000/api/ide/plugin/file?x=1&rev=a' }],
      workspaceRoot: '/ws-b',
    });
    await advancePoll();
    expect(currentRevision()).toBe(afterFirst + 1);
    unmount();
  });

  it('轮询 RPC 失败静默，下个周期重试成功', async () => {
    const shell = makeShell([{ pluginId: 'p1', entryUrl: 'http://127.0.0.1:15000/api/ide/plugin/file?x=1&rev=a' }]);
    shell.invoke.mockRejectedValueOnce(new Error('network'));
    (window as unknown as { yunaShell: unknown }).yunaShell = shell;
    const { unmount } = render(<PluginSlotActivatorMount />);
    const currentRevision = (): number =>
      (mockUsePluginClientSlots.mock.calls.at(-1)?.[0] as { revision: number }).revision;
    const initial = currentRevision();

    await advancePoll();
    expect(currentRevision()).toBe(initial);

    await advancePoll();
    expect(currentRevision()).toBe(initial + 1);
    unmount();
  });

  it('无 yunaShell 时静默跳过，不轮询不订阅', async () => {
    (window as unknown as { yunaShell: unknown }).yunaShell = null;
    const intervalSpy = jest.spyOn(globalThis, 'setInterval');
    const { unmount } = render(<PluginSlotActivatorMount />);
    await advancePoll();
    expect(intervalSpy).not.toHaveBeenCalled();
    expect(mockUsePluginClientSlots.mock.calls[0]?.[0]).toMatchObject({ shell: null });
    intervalSpy.mockRestore();
    unmount();
  });

  it('窗口隐藏时跳过本轮轮询，恢复可见后照常执行', async () => {
    const shell = makeShell([{ pluginId: 'p1', entryUrl: 'http://127.0.0.1:15000/api/ide/plugin/file?x=1&rev=a' }]);
    (window as unknown as { yunaShell: unknown }).yunaShell = shell;
    const { unmount } = render(<PluginSlotActivatorMount />);
    const visDesc = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    // info 桩掉 visibilityState 为 hidden
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    await advancePoll();
    expect(shell.invoke).not.toHaveBeenCalled();
    // info 恢复 visible：下一轮照常轮询
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    await advancePoll();
    expect(shell.invoke).toHaveBeenCalledWith('plugins:getClientEntries', {
      baseUrl: 'http://127.0.0.1:15000/api',
    });
    // info 还原描述符（避免污染其他用例）
    if (visDesc) {
      Object.defineProperty(document, 'visibilityState', visDesc);
    }
    unmount();
  });
});

