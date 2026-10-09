import Store, { Options } from 'electron-store';
import path from 'path';
import {
  clipboard,
  contextBridge,
  ipcRenderer,
  IpcRendererEvent,
  shell,
  webUtils,
} from 'electron';
import { IpcMainKey, StoreStorageKey } from './consts';
import {
  openControlPanel,
  openFileExplorer,
  openInBrowser,
  openMyComputer,
  openNetwork,
  openRecycleBin,
  openSettings,
  openUserProfiles,
  trashFile,
} from './utils/windowOrder';
import { VideoGetInitCoverInWorkerProps } from './utils/node/workers/screenshot_worker';

export type Channels = IpcMainKey | string;

export interface EdgeWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TerminalIntegrationWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface IdeWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type IdeOpenWindowParams = {
  projectPath?: string;
  filePath?: string;
};

export type TerminalIntegrationOpenWindowParams = {
  projectId?: number;
  projectName?: string;
  path?: string;
  sessionId?: string;
  order?: string;
  title?: string;
  autoExec?: boolean;
};

export type TerminalSessionStatus = 'running' | 'exited';

export type TerminalSessionCreateParams = {
  sessionId?: string;
  cwd?: string;
  cols?: number;
  rows?: number;
};

export type TerminalSessionSnapshot = {
  sessionId: string;
  pid: number;
  cwd: string;
  status: TerminalSessionStatus;
  output: string;
  exitCode?: number;
  signal?: number;
};

export type TerminalSessionOutputEvent = {
  sessionId: string;
  data: string;
};

export type TerminalSessionExitEvent = {
  sessionId: string;
  exitCode: number;
  signal?: number;
};

const AIKK_EVENT_CHANNELS = [
  'aikk-message',
  'aikk-status-change',
  'aikk-mood-change',
  'aikk-model-changed',
  'aikk-diagnostic-updated',
  'aikk-desktop-command',
  'aikk-recording-session-change',
] as const;

type AIKKEventChannel = (typeof AIKK_EVENT_CHANNELS)[number];

const isAIKKEventChannel = (channel: string): channel is AIKKEventChannel => {
  return AIKK_EVENT_CHANNELS.includes(channel as AIKKEventChannel);
};

export type StoreApi = {
  set: <T>(key: StoreStorageKey | string, data: T) => void;
  get: <T>(key: StoreStorageKey | string) => T;
  delete: (key: StoreStorageKey | string) => void;
  has: (key: StoreStorageKey | string) => boolean;
  openInEditor(): Promise<void>;
  store: (StoreStorageKey | string)[];
} & Store;

const store = new Store<Record<StoreStorageKey, unknown>>({
  projectName: 'Yuna',
} as Options<Record<StoreStorageKey, unknown>>) as unknown as StoreApi;

// info 扩展宿主 Stage 1 spike：MessagePort 由 preload 代持。
// info MessagePort 为 transferable 对象，无法经 contextBridge 交给页面世界，
// info 故页面世界只通过下方 extHostNode 暴露的 post / onMessage 使用该通道。
let hostNodePort: MessagePort | null = null;

// info 通道就绪标志与就绪回调集合（渲染层须等端口就绪后再放行协议，否则 workbench 首帧会丢失）
let hostNodeReady = false;
const hostNodeReadyHandlers = new Set<() => void>();

// info 页面世界注册的宿主帧处理回调集合
const hostNodeMessageHandlers = new Set<(data: Uint8Array) => void>();

// info 接收主进程下发的 MessagePort（渲染层连接宿主子进程的通道）
ipcRenderer.on('yuna:ext-host-node:port', (event: IpcRendererEvent) => {
  const [port] = event.ports;
  if (!port) {
    return;
  }
  hostNodePort = port;
  port.onmessage = (message: MessageEvent) => {
    const data = message.data as Uint8Array;
    for (const handler of hostNodeMessageHandlers) {
      handler(data);
    }
  };
  port.start();
  hostNodeReady = true;
  for (const handler of hostNodeReadyHandlers) {
    handler();
  }
  // info 一次性通知：触发后清理订阅，避免后续 connect 累积残留回调
  hostNodeReadyHandlers.clear();
});

contextBridge.exposeInMainWorld('electron', {
  screenshot: {
    thumbnail: (data: VideoGetInitCoverInWorkerProps) => {
      ipcRenderer.send(IpcMainKey.ThumbnailChildWork, {
        ...data,
      });
    },
  },
  debug: {
    debug: (...args: unknown[]) => {
      ipcRenderer.send(IpcMainKey.LoggerDebug, ...args);
    },
    info: (...args: unknown[]) => {
      ipcRenderer.send(IpcMainKey.LoggerInfo, ...args);
    },
    warn: (...args: unknown[]) => {
      ipcRenderer.send(IpcMainKey.LoggerWarn, ...args);
    },
    error: (...args: unknown[]) => {
      ipcRenderer.send(IpcMainKey.LoggerError, ...args);
    },
  },
  ipcRenderer: {
    sendMessage(channel: Channels, args: unknown[] = []) {
      ipcRenderer.send(channel, ...args);
    },
    invokeMessage: async (channel: Channels, args: unknown[] = []) => {
      return await ipcRenderer.invoke(channel, ...args);
    },
    on(channel: Channels, func: (...args: unknown[]) => void) {
      const subscription = (_event: IpcRendererEvent, ...args: unknown[]) =>
        func(...args);
      ipcRenderer.on(channel, subscription);

      return () => {
        ipcRenderer.removeListener(channel, subscription);
      };
    },
    once(channel: Channels, func: (...args: unknown[]) => void) {
      ipcRenderer.once(channel, (_event, ...args) => func(...args));
    },
    off(channel: Channels, func: (...args: unknown[]) => void) {
      ipcRenderer.removeListener(channel, func);
    },
  },
  edge: {
    openWindow: () => ipcRenderer.invoke(IpcMainKey.EdgeWindowOpen),
    minimizeCurrentWindow: () => ipcRenderer.invoke(IpcMainKey.EdgeWindowMinimize),
    toggleMaximizeCurrentWindow: () => ipcRenderer.invoke(IpcMainKey.EdgeWindowToggleMaximize),
    closeCurrentWindow: () => ipcRenderer.invoke(IpcMainKey.EdgeWindowClose),
    isCurrentWindowMaximized: () => ipcRenderer.invoke(IpcMainKey.EdgeWindowIsMaximized),
    getCurrentWindowBounds: () => ipcRenderer.invoke(IpcMainKey.EdgeWindowGetBounds),
    setCurrentWindowBounds: (bounds: EdgeWindowBounds) => ipcRenderer.invoke(IpcMainKey.EdgeWindowSetBounds, bounds),
  },
  terminalIntegration: {
    openWindow: (params?: TerminalIntegrationOpenWindowParams) =>
      ipcRenderer.invoke(IpcMainKey.TerminalIntegrationWindowOpen, params),
    minimizeCurrentWindow: () =>
      ipcRenderer.invoke(IpcMainKey.TerminalIntegrationWindowMinimize),
    toggleMaximizeCurrentWindow: () =>
      ipcRenderer.invoke(IpcMainKey.TerminalIntegrationWindowToggleMaximize),
    closeCurrentWindow: () =>
      ipcRenderer.invoke(IpcMainKey.TerminalIntegrationWindowClose),
    isCurrentWindowMaximized: () =>
      ipcRenderer.invoke(IpcMainKey.TerminalIntegrationWindowIsMaximized),
    getCurrentWindowBounds: () =>
      ipcRenderer.invoke(IpcMainKey.TerminalIntegrationWindowGetBounds),
    setCurrentWindowBounds: (bounds: TerminalIntegrationWindowBounds) =>
      ipcRenderer.invoke(IpcMainKey.TerminalIntegrationWindowSetBounds, bounds),
    createSession: (params?: TerminalSessionCreateParams) =>
      ipcRenderer.invoke(IpcMainKey.TerminalSessionCreate, params),
    attachSession: (sessionId: string) =>
      ipcRenderer.invoke(IpcMainKey.TerminalSessionAttach, { sessionId }),
    detachSession: (sessionId: string) =>
      ipcRenderer.invoke(IpcMainKey.TerminalSessionDetach, { sessionId }),
    writeSession: (sessionId: string, data: string) =>
      ipcRenderer.invoke(IpcMainKey.TerminalSessionInput, { sessionId, data }),
    resizeSession: (sessionId: string, cols: number, rows: number) =>
      ipcRenderer.invoke(IpcMainKey.TerminalSessionResize, { sessionId, cols, rows }),
    closeSession: (sessionId: string) =>
      ipcRenderer.invoke(IpcMainKey.TerminalSessionClose, { sessionId }),
    onOpenPaneRequested: (
      func: (payload: TerminalIntegrationOpenWindowParams) => void,
    ) => {
      const subscription = (
        _event: IpcRendererEvent,
        payload: TerminalIntegrationOpenWindowParams,
      ) => func(payload);
      ipcRenderer.on(IpcMainKey.TerminalIntegrationPaneOpen, subscription);

      return () => {
        ipcRenderer.removeListener(IpcMainKey.TerminalIntegrationPaneOpen, subscription);
      };
    },
    onSessionOutput: (
      func: (payload: TerminalSessionOutputEvent) => void,
    ) => {
      const subscription = (
        _event: IpcRendererEvent,
        payload: TerminalSessionOutputEvent,
      ) => func(payload);
      ipcRenderer.on(IpcMainKey.TerminalSessionOutput, subscription);

      return () => {
        ipcRenderer.removeListener(IpcMainKey.TerminalSessionOutput, subscription);
      };
    },
    onSessionExit: (func: (payload: TerminalSessionExitEvent) => void) => {
      const subscription = (
        _event: IpcRendererEvent,
        payload: TerminalSessionExitEvent,
      ) => func(payload);
      ipcRenderer.on(IpcMainKey.TerminalSessionExit, subscription);

      return () => {
        ipcRenderer.removeListener(IpcMainKey.TerminalSessionExit, subscription);
      };
    },
  },
  ide: {
    openWindow: (params?: IdeOpenWindowParams) =>
      ipcRenderer.invoke(IpcMainKey.IdeWindowOpen, params),
    minimizeCurrentWindow: () =>
      ipcRenderer.invoke(IpcMainKey.IdeWindowMinimize),
    toggleMaximizeCurrentWindow: () =>
      ipcRenderer.invoke(IpcMainKey.IdeWindowToggleMaximize),
    closeCurrentWindow: () =>
      ipcRenderer.invoke(IpcMainKey.IdeWindowClose),
    isCurrentWindowMaximized: () =>
      ipcRenderer.invoke(IpcMainKey.IdeWindowIsMaximized),
    getCurrentWindowBounds: () =>
      ipcRenderer.invoke(IpcMainKey.IdeWindowGetBounds),
    setCurrentWindowBounds: (bounds: IdeWindowBounds) =>
      ipcRenderer.invoke(IpcMainKey.IdeWindowSetBounds, bounds),
    onOpenWindowParams: (func: (params?: IdeOpenWindowParams) => void) => {
      const subscription = (_event: IpcRendererEvent, params?: IdeOpenWindowParams) =>
        func(params);
      ipcRenderer.on(IpcMainKey.IdeWindowOpenParams, subscription);

      return () => {
        ipcRenderer.removeListener(IpcMainKey.IdeWindowOpenParams, subscription);
      };
    },
  },
  // info 扩展宿主（Node 进程）：与宿主子进程通信的 MessagePort 通道（port 由 preload 代持）
  extHostNode: {
    // info 请求主进程建立通道（主进程会拉起宿主子进程并下发端口）
    connect: () => {
      ipcRenderer.send('yuna:ext-host-node:connect');
    },
    // info 向宿主子进程发送帧（Uint8Array）
    post: (data: Uint8Array) => {
      hostNodePort?.postMessage(data);
    },
    // info 订阅宿主子进程回帧
    onMessage: (func: (data: Uint8Array) => void) => {
      hostNodeMessageHandlers.add(func);
      return () => {
        hostNodeMessageHandlers.delete(func);
      };
    },
    // info 订阅通道就绪（端口已到达）；已就绪时立即回调
    onReady: (func: () => void) => {
      if (hostNodeReady) {
        func();
        return () => undefined;
      }
      hostNodeReadyHandlers.add(func);
      return () => {
        hostNodeReadyHandlers.delete(func);
      };
    },
  },
  aiKK: {
    onEvent(channel: string, func: (payload: unknown) => void) {
      if (!isAIKKEventChannel(channel)) {
        return undefined;
      }
      const subscription = (_event: IpcRendererEvent, payload: unknown) => {
        func(payload);
      };
      ipcRenderer.on(channel, subscription);

      return () => {
        ipcRenderer.removeListener(channel, subscription);
      };
    },
  },
  // remote,
  store: {
    set: <T>(key: StoreStorageKey, data: T) => {
      store.set(key, data);
    },
    get: (key: StoreStorageKey) => store.get(key),
    delete: (key: StoreStorageKey) => store.delete(key),
    has: (key: StoreStorageKey) => store.has(key),
  },
  desktopApp: {
    openRecycleBin,
    openMyComputer,
    openControlPanel,
    openNetwork,
    openUserProfiles,
    openSettings,
    openFileExplorer,
    openInBrowser,
    trashFile,
  },
  clipboard: {
    getLatestText: () => clipboard.readText(),
    writeText: (text: string) => clipboard.writeText(text),
  },
  pathDispose: {
    // info 获取文件所在目录
    dirname: (filePath: string) => path.dirname(filePath),
    // info 获取文件后缀
    extname: (filePath: string) => path.extname(filePath),
    // info 获取文件名，不带扩展名
    basename: (filePath: string) => path.basename(filePath),
  },
  utils: {
    onQueryFilePath(file: File) {
      // It's best not to expose the full file path to the web content if
      // possible.
      const path = webUtils.getPathForFile(file);
      return path;
    },
  },
  openExternal: (url: string) => shell.openExternal(url),
  platform: process.platform,
});
