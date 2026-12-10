/**
 * 浏览器环境 Mock — 在非 Electron 环境下为 window.electron 提供空实现
 * 防止因 preload 脚本未注入导致的 "Cannot read properties of undefined" 报错
 *
 * 仅在 window.electron 不存在时（即浏览器环境）注入，Electron 原生环境不受影响。
 */
import type { Channels } from '../main/preload';
import type { VideoGetInitCoverInWorkerProps } from '../main/utils/node/workers/screenshot_worker';
import type { StoreStorageKey } from '../main/consts';
import type {
  EdgeWindowBounds,
  EdgeWindowApi,
  IdeWindowApi,
  IdeWindowBounds,
  IdeOpenWindowParams,
  OsaWindowApi,
  PetInstanceStateSnapshot,
  TerminalIntegrationWindowApi,
  ElectronStore,
} from './preload';

/**
 * 在非 Electron 环境下注入 window.electron 的 mock 实现
 * 所有方法均为空操作或 console.warn 提示，确保页面不崩溃
 */
export function injectBrowserMock(): void {
  if (typeof window === 'undefined' || window.electron) {
    return;
  }

  const warn = (msg: string) => {
    console.warn(`[Browser Mock] ${msg}`);
  };

  const mockStore: ElectronStore = {
    get: <T>(_storeKey: StoreStorageKey | string) => {
      warn(`store.get(${String(_storeKey)}) is not available in browser`);
      return undefined as unknown as T;
    },
    set: <T>(_storeKey: StoreStorageKey | string, _data: T) => {
      warn(`store.set(${String(_storeKey)}) is not available in browser`);
    },
    delete: (_storeKey: StoreStorageKey | string) => {
      warn(`store.delete(${String(_storeKey)}) is not available in browser`);
      return undefined as unknown as undefined;
    },
    has: (_storeKey: StoreStorageKey | string) => {
      warn(`store.has(${String(_storeKey)}) is not available in browser`);
      return false;
    },
  };

  const mockEdge: EdgeWindowApi = {
    openWindow: async () => {
      warn('edge.openWindow');
    },
    minimizeCurrentWindow: async () => {
      warn('edge.minimizeCurrentWindow');
    },
    toggleMaximizeCurrentWindow: async () => {
      warn('edge.toggleMaximizeCurrentWindow');
      return false;
    },
    closeCurrentWindow: async () => {
      warn('edge.closeCurrentWindow');
    },
    isCurrentWindowMaximized: async () => {
      warn('edge.isCurrentWindowMaximized');
      return false;
    },
    getCurrentWindowBounds: async () => {
      warn('edge.getCurrentWindowBounds');
      return null;
    },
    setCurrentWindowBounds: async (_bounds: EdgeWindowBounds) => {
      warn('edge.setCurrentWindowBounds');
    },
  };

  const mockTerminalIntegration: TerminalIntegrationWindowApi = {
    openWindow: async () => {
      warn('terminalIntegration.openWindow');
    },
    minimizeCurrentWindow: async () => {
      warn('terminalIntegration.minimizeCurrentWindow');
    },
    toggleMaximizeCurrentWindow: async () => {
      warn('terminalIntegration.toggleMaximizeCurrentWindow');
      return false;
    },
    closeCurrentWindow: async () => {
      warn('terminalIntegration.closeCurrentWindow');
    },
    isCurrentWindowMaximized: async () => {
      warn('terminalIntegration.isCurrentWindowMaximized');
      return false;
    },
    getCurrentWindowBounds: async () => {
      warn('terminalIntegration.getCurrentWindowBounds');
      return null;
    },
    setCurrentWindowBounds: async () => {
      warn('terminalIntegration.setCurrentWindowBounds');
    },
    createSession: async () => {
      warn('terminalIntegration.createSession');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return null as any;
    },
    attachSession: async (_sessionId: string) => {
      warn('terminalIntegration.attachSession');
      return null;
    },
    detachSession: async () => {
      warn('terminalIntegration.detachSession');
    },
    writeSession: async () => {
      warn('terminalIntegration.writeSession');
      return false;
    },
    resizeSession: async () => {
      warn('terminalIntegration.resizeSession');
      return false;
    },
    closeSession: async () => {
      warn('terminalIntegration.closeSession');
      return false;
    },
    onOpenPaneRequested: () => {
      warn('terminalIntegration.onOpenPaneRequested');
      return undefined;
    },
    onSessionOutput: () => {
      warn('terminalIntegration.onSessionOutput');
      return undefined;
    },
    onSessionExit: () => {
      warn('terminalIntegration.onSessionExit');
      return undefined;
    },
  };

  window.electron = {
    screenshot: {
      thumbnail: (_data: VideoGetInitCoverInWorkerProps) => {
        warn('screenshot.thumbnail is not available');
      },
    },
    debug: {
      debug: (...args: unknown[]) => warn(`debug: ${args.join(', ')}`),
      info: (...args: unknown[]) => warn(`info: ${args.join(', ')}`),
      warn: (...args: unknown[]) => warn(`warn: ${args.join(', ')}`),
      error: (...args: unknown[]) => warn(`error: ${args.join(', ')}`),
    },
    pathDispose: {
      dirname: (filePath: string) => {
        const lastSlash = Math.max(
          filePath.lastIndexOf('/'),
          filePath.lastIndexOf('\\'),
        );
        return lastSlash >= 0 ? filePath.substring(0, lastSlash) : '';
      },
      extname: (filePath: string) => {
        const lastDot = filePath.lastIndexOf('.');
        return lastDot >= 0 ? filePath.substring(lastDot) : '';
      },
      basename: (filePath: string) => {
        const lastSlash = Math.max(
          filePath.lastIndexOf('/'),
          filePath.lastIndexOf('\\'),
        );
        return lastSlash >= 0 ? filePath.substring(lastSlash + 1) : filePath;
      },
    },
    store: mockStore,
    ipcRenderer: {
      sendMessage: <T = void>(channel: Channels, _args?: unknown[]) => {
        warn(`IPC sendMessage: ${String(channel)}`);
        return undefined as unknown as T;
      },
      invokeMessage: async (_channel: Channels, _args?: unknown[]) => {
        warn(`IPC invokeMessage: ${String(_channel)}`);
        return undefined;
      },
      on: <T>(_channel: Channels, _func: (...args: T[]) => void) => {
        warn(`IPC on: ${String(_channel)}`);
        return () => {};
      },
      once: (_channel: Channels, _func: (...args: unknown[]) => void) => {
        warn(`IPC once: ${String(_channel)}`);
      },
      off: (_channel: Channels, _func: (...args: unknown[]) => void) => {
        warn(`IPC off: ${String(_channel)}`);
      },
    },
    pet: {
      onEvent: (_func: (payload: unknown) => void) => {
        warn('pet.onEvent');
        return () => {};
      },
      syncWorkState: () => {
        warn('pet.syncWorkState');
      },
      beginDrag: (_point: { x: number; y: number }) => {
        warn('pet.beginDrag');
      },
      moveWindow: (_point: { x: number; y: number }) => {
        warn('pet.moveWindow');
      },
      finishDrag: async (_finalPoint?: { x: number; y: number }) => {
        warn('pet.finishDrag');
        return { side: null, petX: null, petY: null };
      },
      wakeWindow: async () => {
        warn('pet.wakeWindow');
        return { petX: null, petY: null };
      },
      setWindowSize: async (_payload: { size?: number; board?: boolean; tasks?: boolean; chat?: boolean }) => {
        warn('pet.setWindowSize');
        return false;
      },
      onBoardLayout: (_func: (payload: { board: { x: number; y: number } | null; pet: { x: number; y: number } }) => void) => {
        warn('pet.onBoardLayout');
        return () => {};
      },
      reportState: (_payload: { instances: PetInstanceStateSnapshot[] }) => {
        warn('pet.reportState');
      },
      setContentBounds: (_payload: {
        x: number;
        y: number;
        width: number;
        height: number;
        boxX: number;
        boxY: number;
        size: number;
        bottomPad: number;
        vx: number;
        vy: number;
      }) => {
        warn('pet.setContentBounds');
      },
      getScreenGeometry: async () => {
        warn('pet.getScreenGeometry');
        return {
          workArea: { x: 0, y: 0, width: 0, height: 0 },
          displays: [],
        };
      },
      collideResult: (_payload: { targetId: string; vx: number; vy: number }) => {
        warn('pet.collideResult');
      },
      onFlightStates: (
        _func: (
          states: Record<
            string,
            { x: number; y: number; vx: number; vy: number; size: number; bottomPad: number }
          >,
        ) => void,
      ) => {
        warn('pet.onFlightStates');
        return () => {};
      },
      onHit: (_func: (payload: { vx: number; vy: number }) => void) => {
        warn('pet.onHit');
        return () => {};
      },
      triggerWhisper: (_petId: string) => {
        warn('pet.triggerWhisper');
      },
      onWhisperTrigger: (_func: (payload: { petId: string }) => void) => {
        warn('pet.onWhisperTrigger');
        return () => {};
      },
    },
    edge: mockEdge,
    terminalIntegration: mockTerminalIntegration,
    ide: {
      openWindow: async (_params?: IdeOpenWindowParams) => {
        warn('ide.openWindow');
      },
      minimizeCurrentWindow: async () => {
        warn('ide.minimizeCurrentWindow');
      },
      toggleMaximizeCurrentWindow: async () => {
        warn('ide.toggleMaximizeCurrentWindow');
        return false;
      },
      closeCurrentWindow: async () => {
        warn('ide.closeCurrentWindow');
      },
      isCurrentWindowMaximized: async () => {
        warn('ide.isCurrentWindowMaximized');
        return false;
      },
      getCurrentWindowBounds: async (): Promise<IdeWindowBounds | null> => {
        warn('ide.getCurrentWindowBounds');
        return null;
      },
      setCurrentWindowBounds: async (_bounds: IdeWindowBounds) => {
        warn('ide.setCurrentWindowBounds');
      },
      // info 浏览器 mock 无主进程参数推送：返回空取消订阅函数保持接口形状
      onOpenWindowParams: (_func: (params?: IdeOpenWindowParams) => void) => {
        warn('ide.onOpenWindowParams');
        return () => {};
      },
    } satisfies IdeWindowApi,
    osa: {
      // info 浏览器 mock 无主进程窗口能力：仅记录调用保持接口形状
      openWindow: async () => {
        warn('osa.openWindow');
      },
      minimizeCurrentWindow: async () => {
        warn('osa.minimizeCurrentWindow');
      },
      toggleMaximizeCurrentWindow: async () => {
        warn('osa.toggleMaximizeCurrentWindow');
        return false;
      },
      closeCurrentWindow: async () => {
        warn('osa.closeCurrentWindow');
      },
    } satisfies OsaWindowApi,
    desktopApp: {
      openRecycleBin: () => {
        warn('desktopApp.openRecycleBin');
      },
      openMyComputer: () => {
        warn('desktopApp.openMyComputer');
      },
      openControlPanel: () => {
        warn('desktopApp.openControlPanel');
      },
      openNetwork: () => {
        warn('desktopApp.openNetwork');
      },
      openUserProfiles: () => {
        warn('desktopApp.openUserProfiles');
      },
      openSettings: () => {
        warn('desktopApp.openSettings');
      },
      openFileExplorer: () => {
        warn('desktopApp.openFileExplorer');
      },
      openInBrowser: async (url: string) => {
        window.open(url, '_blank');
      },
      trashFile: async () => {
        warn('desktopApp.trashFile');
      },
    },
    clipboard: {
      getLatestText: () => {
        warn('clipboard.getLatestText is not available');
        return undefined;
      },
      writeText: (_text: string) => {
        warn('clipboard.writeText is not available');
      },
    },
    utils: {
      onQueryFilePath: (_file: File) => {
        warn('utils.onQueryFilePath is not available');
        return '';
      },
    },
    openExternal: async (url: string) => {
      window.open(url, '_blank');
    },
    platform: 'browser',
  };
}
