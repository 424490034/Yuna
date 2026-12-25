import fs from 'node:fs';
import path from 'node:path';
import { act, renderHook } from '@testing-library/react';
import axios from 'axios';
import {
  DockInitMenuNames,
  DockInitMenuOptions,
  isStandaloneDockApp,
} from '../../consts/dock';
import { useSystemStart } from '../useSystemStart';

jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn() } }));

jest.mock('../../../../../../../setupAxios', () => ({
  getServePort: () => 51234,
}));

jest.mock('../../../../../../apis/desktop', () => {
  /** 桌面 API hook 的最小替身 */
  const createOpen = () => [{ loading: false }, jest.fn()];
  return {
    useDesktopControlPanel: createOpen,
    useDesktopDownloads: createOpen,
    useDesktopFileExplorer: createOpen,
    useDesktopMyComputer: createOpen,
    useDesktopNetwork: createOpen,
    useDesktopRecycleBin: createOpen,
    useDesktopSetting: createOpen,
  };
});

/** axios.post 的 jest 假实现 */
const postMock = axios.post as unknown as jest.Mock;

/** 清空打开请求的挂起状态（等待微任务链走完） */
const flushPending = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

describe('壁纸 Dock 本地模型入口', () => {
  beforeEach(() => {
    postMock.mockReset();
  });

  it('Dock 内置应用组在 Super Agent 之后包含本地模型', () => {
    const ids = DockInitMenuOptions.map((app) => app.id);
    const osaIndex = ids.indexOf(DockInitMenuNames.OsaApp);
    const localIndex = ids.indexOf(DockInitMenuNames.LocalLlm);
    expect(osaIndex).toBeGreaterThanOrEqual(0);
    expect(localIndex).toBe(osaIndex + 1);

    const localLlm = DockInitMenuOptions[localIndex];
    expect(localLlm.name).toBe('本地模型');
    expect(localLlm.icon).toBe('local-llm');
    expect(isStandaloneDockApp(DockInitMenuNames.LocalLlm)).toBe(true);
    expect(isStandaloneDockApp(DockInitMenuNames.IdeApp)).toBe(true);
    expect(fs.existsSync(path.join(process.cwd(), 'public/img/icon/local-llm.png'))).toBe(true);
  });

  it('Dock 点击把本地模型交给独立窗口打开分支', () => {
    const dockSource = fs.readFileSync(
      path.join(__dirname, '../../components/EnhancedDock/index.tsx'),
      'utf8',
    );
    expect(dockSource).toContain('isStandaloneDockApp(item.id)');
    expect(dockSource).toContain('launchApp(item.id)');
  });

  it('菜单栏不再渲染本地模型快捷图标', () => {
    const menuBarSource = fs.readFileSync(
      path.join(__dirname, '../../components/MenuBar/RightSystemStatus/index.tsx'),
      'utf8',
    );
    expect(menuBarSource).not.toContain('LocalLlmQuick');
    expect(
      fs.existsSync(
        path.join(__dirname, '../../components/MenuBar/RightSystemStatus/LocalLlmQuick.tsx'),
      ),
    ).toBe(false);
  });

  it('点击 Dock 入口会请求打开或聚焦本地模型窗口', async () => {
    postMock.mockResolvedValue({ data: { ok: true } });
    const { result } = renderHook(() => useSystemStart());
    const [, actions] = result.current;
    const handler = actions.onDockInitAppStart(DockInitMenuNames.LocalLlm);
    expect(typeof handler).toBe('function');

    act(() => {
      handler?.();
    });
    expect(postMock).toHaveBeenCalledWith(
      'http://127.0.0.1:51234/api/yuna/window/open',
      { action: 'openLocalLlm', yunaWinId: 'wallpaper' },
      { timeout: 15000 },
    );
    await flushPending();
  });

  it('打开请求进行中重复点击只发送一次请求', async () => {
    let resolvePost: (value: unknown) => void = () => {};
    postMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        }),
    );
    const { result } = renderHook(() => useSystemStart());
    const [, actions] = result.current;
    const handler = actions.onDockInitAppStart(DockInitMenuNames.LocalLlm);

    act(() => {
      handler?.();
      handler?.();
      handler?.();
    });
    expect(postMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvePost({ data: { ok: true } });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });
});
