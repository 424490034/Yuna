/**
 * yunaShell 平台真壳桥（yuan-platform Electron 环境）
 * 窗口类 channel 经 nodeServer /yuna/window/* 由主进程创建/管理真实独立窗口；
 * 其余 channel 委托 mock 实现（终端 PTY 等已由 platformTerminalBridge 打通平台内核）；
 * 传输失败时降级回 mock 单窗模拟，保证功能不中断
 */
import { axiosInstance } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import {
  createYunaShellMock,
  installYunaShellMock,
} from '../mock/yunaShellMock';
import type { YunaShellAPI } from '../types/yunaShell';

/** nodeServer async 独立窗口路由 */
const ASYNC_WINDOW_OPEN_URL = '/yuna/window/open';
const ASYNC_WINDOW_MANAGE_URL = '/yuna/window/manage';
const ASYNC_WINDOW_SIGNAL_URL = '/yuna/window/signal';
/** IDE 自动更新 RPC（检查、下载、安装、状态与下载目录） */
const IDE_UPDATE_RPC_URL = '/ide/update/rpc';

/** 走平台真壳的窗口类 channel 集合 */
const PLATFORM_WINDOW_CHANNELS = new Set<string>([
  'app:newWindow',
  'app:newEditorWindow',
  'app:openOrFocusWindowSurface',
  'app:windowSurfaceStatus',
  'app:windowClose',
  'app:windowMinimize',
  'app:windowToggleMaximize',
  'app:windowMoveBy',
  'app:windowToggleDevTools',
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

/** 读取本窗口身份（主进程创建窗口时写入 URL query 的 yunaWinId） */
const readYunaWinId = (): string | null => {
  try {
    const value = new URLSearchParams(window.location.search).get('yunaWinId');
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
    yunaWinId: readYunaWinId(),
  });
  return resp.data;
};

/** 调用 async 自窗口管理路由 */
const postWindowManage = async (body: Record<string, unknown>): Promise<unknown> => {
  const resp = await axiosInstance.post(ASYNC_WINDOW_MANAGE_URL, {
    ...body,
    yunaWinId: readYunaWinId(),
  });
  return resp.data;
};

/** 调用 async 子窗口信号路由 */
const postWindowSignal = async (body: Record<string, unknown>): Promise<unknown> => {
  const resp = await axiosInstance.post(ASYNC_WINDOW_SIGNAL_URL, {
    ...body,
    yunaWinId: readYunaWinId(),
  });
  return resp.data;
};

/**
 * 创建平台真壳 yunaShell 实例
 * 窗口类 channel 走 nodeServer，其余与订阅函数委托 mock
 */
export const createPlatformYunaShell = (): YunaShellAPI => {
  const mockShell = createYunaShellMock() as unknown as YunaShellAPI;

  const invoke = async (channel: string, ...args: unknown[]): Promise<unknown> => {
    // info 自动更新走主进程真实更新器，不再回落到浏览器演示 mock
    if (channel.startsWith('auto-update:')) {
      try {
        const payload = (args[0] ?? {}) as Record<string, unknown>;
        const response = await axiosInstance.post(IDE_UPDATE_RPC_URL, {
          ...payload,
          action: channel,
        });
        return response.data;
      } catch {
        return { ok: false, error: 'update-service-unreachable' };
      }
    }
    // info 非窗口类 channel 一律委托 mock（含终端/工作区/线程等既有链路）
    if (!PLATFORM_WINDOW_CHANNELS.has(channel)) {
      return mockShell.invoke(channel, ...args);
    }
    // info 纯浏览器环境（无 electron 注入）退回 mock 单窗模拟
    if (!getPlatformElectron()) {
      return mockShell.invoke(channel, ...args);
    }
    // info 平台环境下无窗口身份（yunaWinId 缺失）显式失败：
    // info 假成功会让用户点击最小化/最大化无任何反应，消费方均按 result.ok 安全分支处理
    if (!readYunaWinId()) {
      return { ok: false, error: 'yuna-window-unavailable' };
    }
    try {
      switch (channel) {
        case 'app:newWindow':
          return await postWindowOpen({ action: 'newWindow' });
        case 'app:newEditorWindow': {
          // info 可选种子（projectPath/filePath）：仅新建窗口时作为初始挂载，复用聚焦路径忽略
          // info create=true：始终新建 editor 窗口（种子必达场景，复用聚焦会丢弃种子）
          const seed = (args[0] ?? {}) as { projectPath?: string; filePath?: string; create?: boolean };
          return await postWindowOpen({
            action: 'newEditorWindow',
            ...(seed.projectPath ? { projectPath: seed.projectPath } : {}),
            ...(seed.filePath ? { filePath: seed.filePath } : {}),
            ...(seed.create === true ? { create: true } : {}),
          });
        }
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
        case 'app:windowMoveBy': {
          const dx = typeof args[0] === 'number' ? args[0] : Number(args[0] ?? 0);
          const dy = typeof args[1] === 'number' ? args[1] : Number(args[1] ?? 0);
          return await postWindowManage({ action: 'move', dx, dy });
        }
        case 'app:windowToggleDevTools':
          return await postWindowManage({ action: 'toggleDevTools' });
        case 'app:windowGetState':
          return await postWindowManage({ action: 'getState' });
        case 'browser:openWindow': {
          // 支持可选 URL：未开窗时作为初始 tab，已开窗时新增 tab（由主进程 open 动作处理）
          const url = typeof args[0] === 'string' && args[0].length > 0 ? args[0] : undefined;
          return await postWindowOpen({
            action: 'openBrowser',
            ...(url ? { url } : {}),
          });
        }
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
      // info nodeServer 传输失败显式失败（假成功掩盖窗口操作无效的事实）
      return { ok: false, error: 'yuna-window-service-unreachable' };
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
  } as unknown as YunaShellAPI;
};

/** 安装平台真壳：Electron 环境注入真壳桥，纯浏览器环境回落 mock */
export const installPlatformYunaShell = (): void => {
  if (typeof window === 'undefined') return;
  if (window.yunaShell) return;
  if (!getPlatformElectron()) {
    installYunaShellMock();
    return;
  }
  window.yunaShell = createPlatformYunaShell() as unknown as Window['yunaShell'];
};
