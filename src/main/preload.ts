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
import type { PetInstanceSnapshot } from './utils/petDesktop/petDesktopStateCache';
import { createSharedTextureClientExport } from './utils/sharedTexture/preloadClient';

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

/** 跨窗口跳转意图（会话恢复/联动聚焦共用） */
export interface SurfaceJumpIntent {
	/** 目标界面 */
	target: 'ide';
	/** 目标会话 id */
	threadId?: string;
}

export type IdeOpenWindowParams = {
  projectPath?: string;
  filePath?: string;
  /** 跨界面跳转意图（可选；缺失时保持原有打开语义） */
  jump?: SurfaceJumpIntent;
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

/** 桌宠事件白名单频道（与主进程 petIdeEventBridge 常量一致） */
const PET_DESKTOP_EVENT_CHANNEL = 'pet-desktop:event';

export type StoreApi = {
  set: <T>(key: StoreStorageKey | string, data: T) => void;
  get: <T>(key: StoreStorageKey | string) => T;
  delete: (key: StoreStorageKey | string) => void;
  has: (key: StoreStorageKey | string) => boolean;
} & Store;

// info electron-store 惰性单例：每个渲染窗口都会执行 preload，顶层构造会为每个窗口
// info 解析一次配置 JSON；改为首次访问时构造，未使用 store 的窗口（截图/录屏等）零开销
let storeInstance: StoreApi | null = null;

// info 获取 store 单例（同步，首次调用时构造）
function getStore(): StoreApi {
  if (!storeInstance) {
    storeInstance = new Store<Record<StoreStorageKey, unknown>>({
      projectName: 'Yuna',
    } as Options<Record<StoreStorageKey, unknown>>) as unknown as StoreApi;
  }
  return storeInstance;
}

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
    openWindow: (params?: { url?: string }) =>
      ipcRenderer.invoke(IpcMainKey.EdgeWindowOpen, params),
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
  // info Super-agent（OSA）窗口：与 IDE 平级的独立应用，主进程全局单例复用
  osa: {
    openWindow: () => ipcRenderer.invoke(IpcMainKey.OsaWindowOpen),
    // info 无边框窗口拖动兜底：头部 pointer 拖动时按光标屏幕坐标差增量移动窗口
    moveWindow: (dx: number, dy: number) =>
      ipcRenderer.invoke(IpcMainKey.OsaWindowMove, { dx, dy }),
    minimizeCurrentWindow: () => ipcRenderer.invoke(IpcMainKey.OsaWindowMinimize),
    toggleMaximizeCurrentWindow: () =>
      ipcRenderer.invoke(IpcMainKey.OsaWindowToggleMaximize),
    closeCurrentWindow: () => ipcRenderer.invoke(IpcMainKey.OsaWindowClose),
  },
  // info SA 群聊团队任务板 IPC（Team Core 唯一权威在 IDE 主进程；只走 IPC，不建 HTTP 长连接）
  saTeam: {
    /** 读取本群任务板（teamId 形如 sa-group:12） */
    list: (teamId: string, actorId = 'lead', roster?: unknown) =>
      ipcRenderer.invoke('sa-team:invoke', { action: 'team.list', env: { teamId, actorId, roster, payload: { limit: 100 } } }),
    /** 读取单个任务 */
    get: (teamId: string, taskId: string, actorId = 'lead', roster?: unknown) =>
      ipcRenderer.invoke('sa-team:invoke', { action: 'team.get', env: { teamId, taskId, actorId, roster, payload: { taskId } } }),
    /** 通用团队动作（仅 team.* 白名单；命名空间限 sa-group:*） */
    invoke: (action: string, env: unknown) => ipcRenderer.invoke('sa-team:invoke', { action, env }),
    /** 订阅团队任务事件帧（仅 IPC 推送）；返回取消订阅函数，会移除监听并通知主进程退订 */
    subscribe: (listener: (frame: unknown) => void): (() => void) => {
      // IPC 事件监听器：只把帧内容交给业务回调，不暴露 Electron event
      const subscription = (_event: IpcRendererEvent, frame: unknown) => listener(frame);
      ipcRenderer.send('sa-team:event:subscribe');
      ipcRenderer.on('sa-team:event', subscription);
      return () => {
        ipcRenderer.removeListener('sa-team:event', subscription);
        ipcRenderer.send('sa-team:event:unsubscribe');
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
  pet: {
    onEvent(func: (payload: unknown) => void) {
      const subscription = (_event: IpcRendererEvent, payload: unknown) => {
        func(payload);
      };
      ipcRenderer.on(PET_DESKTOP_EVENT_CHANNEL, subscription);
      // info 订阅就绪即请求主进程补推设置快照（消除 ready-to-show 早于渲染层订阅的竞态丢推）
      ipcRenderer.send(IpcMainKey.PetSettingsSync);

      return () => {
        ipcRenderer.removeListener(PET_DESKTOP_EVENT_CHANNEL, subscription);
      };
    },
    // info 工作事件订阅就绪即请求主进程补推当前工作态（消除 ready-to-show 早于订阅的竞态丢推）
    syncWorkState: () => {
      ipcRenderer.send(IpcMainKey.PetWorkStateSync);
    },
    // info 拖动开始：记录光标与窗口起点并锁定穿透守卫
    beginDrag: (point: { x: number; y: number }, options?: { follow?: boolean }) => {
      ipcRenderer.send(IpcMainKey.PetDragStart, { ...point, follow: options?.follow === true });
    },
    // info 拖动位移：按光标累计位移移动实体小窗
    moveWindow: (point: { x: number; y: number }) => {
      ipcRenderer.send(IpcMainKey.PetMoveWindow, point);
    },
    // info 拖动落定：返回宠物屏幕坐标（可回传物理甩抛后的最终位置）
    finishDrag: (
      finalPoint?: { x: number; y: number },
    ): Promise<{ side: 'left' | 'right' | null; petX: number | null; petY: number | null }> =>
      ipcRenderer.invoke(IpcMainKey.PetFinishDrag, finalPoint),
    // info 贴边唤出：窗口回到贴边前位置，返回宠物屏幕坐标
    wakeWindow: (): Promise<{ petX: number | null; petY: number | null }> =>
      ipcRenderer.invoke(IpcMainKey.PetWakeWindow),
    // info 窗口尺寸同步：宠物尺寸变化或看板/任务面板切换
    setWindowSize: (payload: { size?: number; board?: boolean; tasks?: boolean; chat?: boolean }): Promise<boolean> =>
      ipcRenderer.invoke(IpcMainKey.PetSetWindowSize, payload),
    // info 订阅铺放布局推送（宠物/看板窗口内坐标；board 为 null 表示宠物模式）
    onBoardLayout: (func: (payload: { board: { x: number; y: number } | null; pet: { x: number; y: number } }) => void) => {
      const subscription = (_event: IpcRendererEvent, payload: { board: { x: number; y: number } | null; pet: { x: number; y: number } }) => {
        func(payload);
      };
      ipcRenderer.on(IpcMainKey.PetBoardLayout, subscription);

      return () => {
        ipcRenderer.removeListener(IpcMainKey.PetBoardLayout, subscription);
      };
    },
    // info 状态快照上报：500ms 周期推送实例状态（位置/朝向/动画/睡觉/气泡）到主进程缓存
    reportState: (payload: { instances: PetInstanceSnapshot[] }) => {
      ipcRenderer.send(IpcMainKey.PetStateReport, payload);
    },
    // info 窗口跟随：按本体屏幕坐标设置本实例窗口内容区边界（世界坐标）
    setContentBounds: (payload: {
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
      ipcRenderer.send(IpcMainKey.PetSetContentBounds, payload);
    },
    // info 屏幕几何（显示器工作区并集 + 逐屏列表；物理世界坐标基准）
    getScreenGeometry: (): Promise<{
      workArea: { x: number; y: number; width: number; height: number };
      displays: Array<{
        id: number;
        bounds: { x: number; y: number; width: number; height: number };
        workArea: { x: number; y: number; width: number; height: number };
        scaleFactor: number;
      }>;
    }> => ipcRenderer.invoke(IpcMainKey.PetScreenGeometry),
    // info 跨窗碰撞结果转发（飞行方把动量转给目标窗口）
    collideResult: (payload: { targetId: string; vx: number; vy: number }) => {
      ipcRenderer.send(IpcMainKey.PetCollideResult, payload);
    },
    // info 订阅跨窗碰撞站场（全部实例世界坐标状态广播）
    onFlightStates: (func: (states: Record<string, unknown>) => void) => {
      const subscription = (
        _event: IpcRendererEvent,
        payload: Record<string, unknown>,
      ) => func(payload);
      ipcRenderer.on(IpcMainKey.PetFlightStates, subscription);
      return () => {
        ipcRenderer.removeListener(IpcMainKey.PetFlightStates, subscription);
      };
    },
    // info 订阅被撞通知（目标窗口接收动量）
    onHit: (func: (payload: { vx: number; vy: number }) => void) => {
      const subscription = (
        _event: IpcRendererEvent,
        payload: { vx: number; vy: number },
      ) => func(payload);
      ipcRenderer.on(IpcMainKey.PetHit, subscription);
      return () => {
        ipcRenderer.removeListener(IpcMainKey.PetHit, subscription);
      };
    },
    // info 碎碎念跨窗触发：主实例调度器请求目标实例窗口执行一次碎碎念
    triggerWhisper: (petId: string) => {
      ipcRenderer.send(IpcMainKey.PetWhisperTrigger, { petId });
    },
    // info 订阅碎碎念触发（主进程转发到本实例窗口）
    onWhisperTrigger: (func: (payload: { petId: string }) => void) => {
      const subscription = (
        _event: IpcRendererEvent,
        payload: { petId: string },
      ) => func(payload);
      ipcRenderer.on(IpcMainKey.PetWhisperTrigger, subscription);
      return () => {
        ipcRenderer.removeListener(IpcMainKey.PetWhisperTrigger, subscription);
      };
    },
  },
  // remote,
  store: {
    set: <T>(key: StoreStorageKey, data: T) => {
      getStore().set(key, data);
    },
    get: (key: StoreStorageKey) => getStore().get(key),
    delete: (key: StoreStorageKey) => getStore().delete(key),
    has: (key: StoreStorageKey) => getStore().has(key),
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

// info dsh 桌面桥：共享纹理消费接口（渲染层 dsh-shared-texture 客户端读取 dshDesktop.textures）
contextBridge.exposeInMainWorld('dshDesktop', {
  textures: createSharedTextureClientExport({
    on: (channel: string, listener: (event: unknown, value: unknown) => void) => {
      const subscription = (event: IpcRendererEvent, value: unknown) => listener(event, value);
      ipcRenderer.on(channel, subscription);
      return () => {
        ipcRenderer.removeListener(channel, subscription);
      };
    },
    send: (channel: string, ...args: unknown[]) => {
      ipcRenderer.send(channel, ...args);
    },
  }),
});
