/**
 * asyncShell 平台真壳桥（yuan-platform Electron 环境）
 * 窗口类 channel 经 nodeServer /async/window/* 由主进程创建/管理真实独立窗口；
 * 其余 channel 委托 mock 实现（终端 PTY 等已由 platformTerminalBridge 打通平台内核）；
 * 传输失败时降级回 mock 单窗模拟，保证功能不中断
 */
import { axiosInstance } from '../../../config/setupAxios';
import {
  createAsyncShellMock,
  installAsyncShellMock,
} from '../mock/asyncShellMock';
import type { AsyncShellAPI } from '../types/asyncShell';

/** nodeServer async 独立窗口路由 */
const ASYNC_WINDOW_OPEN_URL = '/async/window/open';
const ASYNC_WINDOW_MANAGE_URL = '/async/window/manage';
const ASYNC_WINDOW_SIGNAL_URL = '/async/window/signal';

/** 走平台真壳的窗口类 channel 集合 */
const PLATFORM_WINDOW_CHANNELS = new Set<string>([
  'app:newWindow',
  'app:newEditorWindow',
  'app:openOrFocusWindowSurface',
  'app:windowSurfaceStatus',
  'app:windowClose',
  'app:windowMinimize',
  'app:windowToggleMaximize',
  'app:windowGetState',
  'browser:openWindow',
  'terminalWindow:open',
  'browser:windowReady',
]);

/** 平台 electron preload 透传能力（仅类型约束用） */
type PlatformElectron = {
  ipcRenderer?: Record<string, unknown>;
};

/** 获取平台 electron 注入对象（不存在时返回 null） */
const getPlatformElectron = (): PlatformElectron | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  const candidate = (window as unknown as { electron?: PlatformElectron }).electron;
  return candidate?.ipcRenderer ? candidate : null;
};

/** 读取本窗口身份（主进程创建窗口时写入 URL query 的 asyncWinId） */
const readAsyncWinId = (): string | null => {
  try {
    const value = new URLSearchParams(window.location.search).get('asyncWinId');
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
};

/** 调用 async 窗口打开/聚焦路由 */
// info 豁免 useRequest 规范：此处为非组件上下文的 shell.invoke 通道实现，React Hook 不适用
const postWindowOpen = async (body: Record<string, unknown>): Promise<unknown> => {
  const resp = await axiosInstance.post(ASYNC_WINDOW_OPEN_URL, {
    ...body,
    asyncWinId: readAsyncWinId(),
  });
  return resp.data;
};

/** 调用 async 自窗口管理路由 */
const postWindowManage = async (body: Record<string, unknown>): Promise<unknown> => {
  const resp = await axiosInstance.post(ASYNC_WINDOW_MANAGE_URL, {
    ...body,
    asyncWinId: readAsyncWinId(),
  });
  return resp.data;
};

/** 调用 async 子窗口信号路由 */
const postWindowSignal = async (body: Record<string, unknown>): Promise<unknown> => {
  const resp = await axiosInstance.post(ASYNC_WINDOW_SIGNAL_URL, {
    ...body,
    asyncWinId: readAsyncWinId(),
  });
  return resp.data;
};

/**
 * 创建平台真壳 asyncShell 实例
 * 窗口类 channel 走 nodeServer，其余与订阅函数委托 mock
 */
export const createPlatformAsyncShell = (): AsyncShellAPI => {
  const mockShell = createAsyncShellMock() as unknown as AsyncShellAPI;

  const invoke = async (channel: string, ...args: unknown[]): Promise<unknown> => {
    // info 非窗口类 channel 一律委托 mock（含终端/工作区/线程等既有链路）
    if (!PLATFORM_WINDOW_CHANNELS.has(channel)) {
      return mockShell.invoke(channel, ...args);
    }
    // info 无窗口身份时退回 mock 单窗模拟（宿主窗口未携带 asyncWinId 的场景）
    if (!readAsyncWinId()) {
      return mockShell.invoke(channel, ...args);
    }
    try {
      switch (channel) {
        case 'app:newWindow':
          return await postWindowOpen({ action: 'newWindow' });
        case 'app:newEditorWindow':
          return await postWindowOpen({ action: 'newEditorWindow' });
        case 'app:openOrFocusWindowSurface':
          return await postWindowOpen({
            action: args[0] === 'editor' ? 'openOrFocusEditor' : 'openOrFocusAgent',
          });
        case 'app:windowSurfaceStatus':
          return await postWindowManage({
            action: 'surfaceStatus',
            surface: args[0] === 'editor' ? 'editor' : 'agent',
          });
        case 'app:windowClose':
          return await postWindowManage({ action: 'close' });
        case 'app:windowMinimize':
          return await postWindowManage({ action: 'minimize' });
        case 'app:windowToggleMaximize':
          return await postWindowManage({ action: 'toggleMaximize' });
        case 'app:windowGetState':
          return await postWindowManage({ action: 'getState' });
        case 'browser:openWindow':
          return await postWindowOpen({ action: 'openBrowser' });
        case 'terminalWindow:open': {
          const options = args[0] as { startPage?: boolean } | undefined;
          return await postWindowOpen({
            action: 'openTerminal',
            startPage: options?.startPage === true,
          });
        }
        case 'browser:windowReady':
          return await postWindowSignal({ type: 'browserReady' });
        default:
          return mockShell.invoke(channel, ...args);
      }
    } catch {
      // info nodeServer 传输失败降级 mock 单窗模拟，保证操作不中断
      return mockShell.invoke(channel, ...args);
    }
  };

  return {
    ...mockShell,
    invoke,
    // info 桥接 preload webUtils.getPathForFile 真实路径能力（拖拽附件直引快路径）；失败回落 null 走 base64
    getPathForFile: (file: File): string | null => {
      const electron = getPlatformElectron() as unknown as {
        utils?: { onQueryFilePath?: (f: File) => string };
      } | null;
      try {
        const path = electron?.utils?.onQueryFilePath?.(file);
        return typeof path === 'string' && path.length > 0 ? path : null;
      } catch {
        return null;
      }
    },
  } as unknown as AsyncShellAPI;
};

/** 安装平台真壳：Electron 环境注入真壳桥，纯浏览器环境回落 mock */
export const installPlatformAsyncShell = (): void => {
  if (typeof window === 'undefined') return;
  if (window.asyncShell) return;
  if (!getPlatformElectron()) {
    installAsyncShellMock();
    return;
  }
  window.asyncShell = createPlatformAsyncShell() as unknown as Window['asyncShell'];
};
