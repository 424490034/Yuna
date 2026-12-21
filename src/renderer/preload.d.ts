/* eslint-disable @typescript-eslint/no-explicit-any */
import { Channels } from '../main/preload';
import { StoreStorageKey } from './src/consts/storage';
import { VideoGetInitCoverInWorkerProps } from '../main/utils/node/workers/screenshot_worker';

export type RemoteMainInterface = {
  app: Electron.App;
  autoUpdater: Electron.AutoUpdater;
  BrowserView: typeof Electron.BrowserView;
  BrowserWindow: typeof Electron.BrowserWindow;
  clipboard: Electron.Clipboard;
  contentTracing: Electron.ContentTracing;
  crashReporter: Electron.CrashReporter;
  desktopCapturer: Electron.DesktopCapturer;
  dialog: Electron.Dialog;
  globalShortcut: Electron.GlobalShortcut;
  inAppPurchase: Electron.InAppPurchase;
  ipcMain: Electron.IpcMain;
  Menu: typeof Electron.Menu;
  MenuItem: typeof Electron.MenuItem;
  MessageChannelMain: typeof Electron.MessageChannelMain;
  nativeImage: typeof Electron.NativeImage;
  nativeTheme: Electron.NativeTheme;
  net: Electron.Net;
  netLog: Electron.NetLog;
  Notification: typeof Electron.Notification;
  powerMonitor: Electron.PowerMonitor;
  powerSaveBlocker: Electron.PowerSaveBlocker;
  protocol: Electron.Protocol;
  safeStorage: Electron.SafeStorage;
  screen: Electron.Screen;
  session: typeof Electron.Session;
  ShareMenu: typeof Electron.ShareMenu;
  shell: Electron.Shell;
  systemPreferences: Electron.SystemPreferences;
  TouchBar: typeof Electron.TouchBar;
  Tray: typeof Electron.Tray;
  webContents: typeof Electron.WebContents;
  webFrameMain: typeof Electron.WebFrameMain;
  getCurrentWebContents(): Electron.WebContents;
  getCurrentWindow(): Electron.BrowserWindow;
  getGlobal(name: string): void;
  process: NodeJS.Process;
  require: NodeJS.Require;
};

export type ElectronStore = {
  get: <T>(storeKey: StoreStorageKey | string) => T;
  set: <T>(storeKey: StoreStorageKey | string, data: T) => void;
  delete: (storeKey: StoreStorageKey | string) => undefined;
  has: (storeKey: StoreStorageKey | string) => boolean;
};

export interface EdgeWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type EdgeWindowApi = {
  // info 可选 url：未开窗时作为首个标签页，已开窗时新建标签页打开
  openWindow: (params?: { url?: string }) => Promise<void>;
  minimizeCurrentWindow: () => Promise<void>;
  toggleMaximizeCurrentWindow: () => Promise<boolean>;
  closeCurrentWindow: () => Promise<void>;
  isCurrentWindowMaximized: () => Promise<boolean>;
  getCurrentWindowBounds: () => Promise<EdgeWindowBounds | null>;
  setCurrentWindowBounds: (bounds: EdgeWindowBounds) => Promise<void>;
};

export type TerminalIntegrationWindowBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type IdeWindowBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** 跨窗口跳转意图（会话恢复/联动聚焦共用） */
export type SurfaceJumpIntent = {
  /** 目标界面 */
  target: 'ide';
  /** 目标会话 id */
  threadId?: string;
};

export type IdeOpenWindowParams = {
  projectPath?: string;
  filePath?: string;
  /** 跨界面跳转意图（可选） */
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

export type TerminalIntegrationWindowApi = {
  openWindow: (
    params?: TerminalIntegrationOpenWindowParams,
  ) => Promise<void>;
  minimizeCurrentWindow: () => Promise<void>;
  toggleMaximizeCurrentWindow: () => Promise<boolean>;
  closeCurrentWindow: () => Promise<void>;
  isCurrentWindowMaximized: () => Promise<boolean>;
  getCurrentWindowBounds: () => Promise<TerminalIntegrationWindowBounds | null>;
  setCurrentWindowBounds: (
    bounds: TerminalIntegrationWindowBounds,
  ) => Promise<void>;
  createSession: (
    params?: TerminalSessionCreateParams,
  ) => Promise<TerminalSessionSnapshot>;
  attachSession: (sessionId: string) => Promise<TerminalSessionSnapshot | null>;
  detachSession: (sessionId: string) => Promise<void>;
  writeSession: (sessionId: string, data: string) => Promise<boolean>;
  resizeSession: (
    sessionId: string,
    cols: number,
    rows: number,
  ) => Promise<boolean>;
  closeSession: (sessionId: string) => Promise<boolean>;
  onOpenPaneRequested: (
    func: (payload: TerminalIntegrationOpenWindowParams) => void,
  ) => (() => void) | undefined;
  onSessionOutput: (
    func: (payload: TerminalSessionOutputEvent) => void,
  ) => (() => void) | undefined;
  onSessionExit: (
    func: (payload: TerminalSessionExitEvent) => void,
  ) => (() => void) | undefined;
};

export type IdeWindowApi = {
  openWindow: (params?: IdeOpenWindowParams) => Promise<void>;
  minimizeCurrentWindow: () => Promise<void>;
  toggleMaximizeCurrentWindow: () => Promise<boolean>;
  closeCurrentWindow: () => Promise<void>;
  isCurrentWindowMaximized: () => Promise<boolean>;
  getCurrentWindowBounds: () => Promise<IdeWindowBounds | null>;
  setCurrentWindowBounds: (bounds: IdeWindowBounds) => Promise<void>;
  // info 订阅 IDE 窗口打开参数推送（单例复用窗口时联动切换工作区）
  onOpenWindowParams: (
    func: (params?: IdeOpenWindowParams) => void,
  ) => () => void;
};

/** Super-agent（OSA）窗口 API（与 IDE 平级的独立应用窗口） */
export type OsaWindowApi = {
  /** 打开或聚焦 Super-agent 窗口（主进程单例复用） */
  openWindow: () => Promise<void>;
  /** 最小化当前 Super-agent 窗口 */
  minimizeCurrentWindow: () => Promise<void>;
  /** 切换当前 Super-agent 窗口最大化状态，返回切换后是否最大化 */
  toggleMaximizeCurrentWindow: () => Promise<boolean>;
  /** 关闭当前 Super-agent 窗口 */
  closeCurrentWindow: () => Promise<void>;
};

/** 桌宠铺放布局负载（board 为 null 表示宠物模式） */
export type PetBoardLayoutPayload = {
  /** 看板左上角窗口内坐标（null=宠物模式） */
  board: { x: number; y: number } | null;
  /** 宠物左上角窗口内坐标 */
  pet: { x: number; y: number };
};

/** 单实例状态快照（世界坐标；与主进程 petDesktopStateCache 缓存结构一致） */
export type PetInstanceStateSnapshot = {
  /** 实例唯一 id */
  id: string;
  /** 宠物左上角窗口内 x（px） */
  x: number;
  /** 宠物左上角窗口内 y（px） */
  y: number;
  /** 朝向（left=默认，right=镜像） */
  facing: 'left' | 'right';
  /** 当前播放动画名（空串=未知/未播放） */
  anim: string;
  /** 是否睡觉中 */
  sleeping: boolean;
  /** 当前气泡文案（null=无气泡） */
  bubble: string | null;
};

/** 窗口跟随负载（世界坐标：窗口内容区边界 + 本体包围盒与速度） */
export type PetWindowFollowBounds = {
  /** 窗口内容区左上角 x（世界坐标） */
  x: number;
  /** 窗口内容区左上角 y（世界坐标） */
  y: number;
  /** 窗口内容区宽（px） */
  width: number;
  /** 窗口内容区高（px） */
  height: number;
  /** 本体包围盒左上角 x（世界坐标） */
  boxX: number;
  /** 本体包围盒左上角 y（世界坐标） */
  boxY: number;
  /** 本体边长（px） */
  size: number;
  /** 本体底部余量（px；碰撞检测基准） */
  bottomPad: number;
  /** 本体水平速度（px/s；碰撞动量用） */
  vx: number;
  /** 本体竖直速度（px/s） */
  vy: number;
};

/** 跨窗碰撞站场单实例（世界坐标包围盒与速度） */
export type PetFlightState = {
  /** 包围盒左上角 x */
  x: number;
  /** 包围盒左上角 y */
  y: number;
  /** 水平速度 */
  vx: number;
  /** 竖直速度 */
  vy: number;
  /** 本体边长 */
  size: number;
  /** 底部余量 */
  bottomPad: number;
};

/** 屏幕几何（显示器工作区并集 + 逐屏列表） */
export type PetScreenGeometry = {
  /** 工作区并集（世界坐标物理边界） */
  workArea: { x: number; y: number; width: number; height: number };
  /** 逐屏列表 */
  displays: Array<{
    /** 显示器 id */
    id: number;
    /** 屏幕边界 */
    bounds: { x: number; y: number; width: number; height: number };
    /** 工作区 */
    workArea: { x: number; y: number; width: number; height: number };
    /** 缩放比 */
    scaleFactor: number;
  }>;
};

/** 桌宠事件与窗口控制 API（主进程 petIdeEventBridge 推送 + 窗口控制 IPC） */
export type PetSafeEventApi = {
  onEvent: (func: (payload: unknown) => void) => () => void;
  /** 工作事件订阅就绪后请求主进程补推当前工作态（消除启动竞态） */
  syncWorkState: () => void;
  /** 拖动开始：记录光标与窗口起点并锁定穿透守卫（follow=跟随式拖动，窗口由跟随通道驱动） */
  beginDrag: (point: { x: number; y: number }, options?: { follow?: boolean }) => void;
  /** 拖动位移：按光标累计位移移动实体小窗 */
  moveWindow: (point: { x: number; y: number }) => void;
  /** 拖动落定：返回宠物屏幕坐标（可回传物理甩抛后的最终位置） */
  finishDrag: (
    finalPoint?: { x: number; y: number },
  ) => Promise<{ side: 'left' | 'right' | null; petX: number | null; petY: number | null; petId?: string | null }>;
  /** 贴边唤出：窗口回到贴边前位置，返回宠物屏幕坐标 */
  wakeWindow: () => Promise<{ petX: number | null; petY: number | null; petId?: string | null }>;
  /** 窗口尺寸同步：宠物尺寸变化或看板/任务面板切换 */
  setWindowSize: (payload: { size?: number; board?: boolean; tasks?: boolean; chat?: boolean }) => Promise<boolean>;
  /** 订阅铺放布局推送（宠物/看板窗口内坐标） */
  onBoardLayout: (func: (payload: PetBoardLayoutPayload) => void) => () => void;
  /** 状态快照上报：500ms 周期推送实例状态到主进程缓存 */
  reportState: (payload: { instances: PetInstanceStateSnapshot[] }) => void;
  /** 窗口跟随：按本体屏幕坐标设置本实例窗口内容区边界（世界坐标） */
  setContentBounds: (payload: PetWindowFollowBounds) => void;
  /** 屏幕几何（显示器工作区并集 + 逐屏列表；物理世界坐标基准） */
  getScreenGeometry: () => Promise<PetScreenGeometry>;
  /** 跨窗碰撞结果转发（飞行方把动量转给目标窗口） */
  collideResult: (payload: { targetId: string; vx: number; vy: number }) => void;
  /** 订阅跨窗碰撞站场（全部实例世界坐标状态广播） */
  onFlightStates: (func: (states: Record<string, PetFlightState>) => void) => () => void;
  /** 订阅被撞通知（目标窗口接收动量） */
  onHit: (func: (payload: { vx: number; vy: number }) => void) => () => void;
  /** 碎碎念跨窗触发（主实例调度器请求目标实例窗口执行一次碎碎念） */
  triggerWhisper: (petId: string) => void;
  /** 订阅碎碎念触发（主进程转发到本实例窗口） */
  onWhisperTrigger: (func: (payload: { petId: string }) => void) => () => void;
};

declare global {
  interface Window {
    showSaveFilePicker: any;
    Prism: any;
    android: {
      onClose?: () => void;
    };
    /** info 浏览器环境下可能为 undefined（preload 未注入），请使用可选链访问 */
    electron?: {
      screenshot: {
        thumbnail: (data: VideoGetInitCoverInWorkerProps) => void;
      };
      debug: {
        debug: (...args: unknown[]) => void;
        info: (...args: unknown[]) => void;
        warn: (...args: unknown[]) => void;
        error: (...args: unknown[]) => void;
      };
      pathDispose: {
        dirname: (filePath: string) => string;
        extname: (filePath: string) => string;
        basename: (filePath: string) => string;
      };
      store: ElectronStore;
      pet: PetSafeEventApi;
      // remote: RemoteMainInterface;
      ipcRenderer: {
        sendMessage<T = void>(channel: Channels, args?: unknown[]): T;
        invokeMessage: (channel: Channels, args?: unknown[]) => Promise<any>;
        on<T>(
          channel: Channels,
          func: (...args: T[]) => void,
        ): (() => void) | undefined;
        once(channel: Channels, func: (...args: unknown[]) => void): void;
        off(channel: Channels, func: (...args: unknown[]) => void): void;
      };
      edge: EdgeWindowApi;
      terminalIntegration: TerminalIntegrationWindowApi;
      ide: IdeWindowApi;
      osa: OsaWindowApi;
      /** info 扩展宿主（Node 进程）：与宿主子进程通信的 MessagePort 通道 */
      extHostNode?: {
        connect: () => void;
        post: (data: Uint8Array) => void;
        onMessage: (func: (data: Uint8Array) => void) => () => void;
        onReady: (func: () => void) => () => void;
      };
      desktopApp: {
        openRecycleBin: () => void;
        openMyComputer: () => void;
        openControlPanel: () => void;
        openNetwork: () => void;
        openUserProfiles: () => void;
        openSettings: () => void;
        openFileExplorer: () => void;
        openInBrowser: (url: string, silent?: boolean) => Promise<void>;
        trashFile: (filePath: string) => Promise<void>;
      };
      clipboard: {
        getLatestText: () => Promise<string> | string | undefined;
        writeText: (text: string) => Promise<void> | void;
      };
      utils: {
        onQueryFilePath: (file: File) => string;
      };
      openExternal: (url: string) => Promise<void>;
      platform: string;
      /** info 综合管理页面浏览器环境桩标记（仅 manage 页面注入） */
      isManageStub?: true;
    };
    onstart: NodeJS.Timeout | undefined;
    BatteryManager: any;
    dycalendar: any;
    terminalHandle: Record<
      string,
      {
        terminalCopy: (() => string) | undefined;
        terminalPaste:
          | ((command: string, autoexec?: boolean) => void)
          | undefined;
      }
    >;
  }
}

export {};
