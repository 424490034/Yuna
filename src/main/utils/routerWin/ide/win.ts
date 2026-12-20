import { BrowserWindow, nativeTheme } from 'electron';
import path from 'node:path';
import { PreloadPath } from '../../../main';
import { appPath, isDevelopment } from '../../../config/config';
import { IpcMainKey, StoreStorageKey } from '../../../consts';
import { settingsStore } from '../../nodeServer/server/ideAsync/settingsRpc';
import {
  extractWorkspaceFilePathsFromArgv,
} from '../../nodeServer/server/ideAsync/workspaceFileCore';
import {
  attachPreventUnloadConfirm,
  registerYunaHostWindow,
} from './yunaAppWindow';
import { trackSharedTextureWindow } from '../../sharedTexture/windows';
import { claimBootAnimPlayback, BOOT_ANIM_URL_PARAM } from './bootAnimGate';
import { createIdeLoadRecoveryController } from './ideWinLoadRecovery';
import { resolveIdePackagePageUrl, waitForIdePageOrigin } from './idePageUrl';

/** IDE 窗口边界 */
export interface IdeWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 跨窗口跳转意图（与 preload 的类型保持一致，避免主/渲染两侧漂移） */
export interface SurfaceJumpIntent {
  /** 目标界面 */
  target: 'ide';
  /** 目标会话 id */
  threadId?: string;
}

/** IDE 窗口打开参数 */
export type IdeOpenWindowParams = {
  /** 打开的项目路径 */
  projectPath?: string;
  /** 打开的文件路径 */
  filePath?: string;
  /** 跨界面跳转意图（可选） */
  jump?: SurfaceJumpIntent;
};

const IDE_WIN_MIN_WIDTH = 900;
const IDE_WIN_MIN_HEIGHT = 600;
const IDE_WIN_MAX_WIDTH = 10000;
const IDE_WIN_MAX_HEIGHT = 10000;

/** 窗口初始配色方案 */
type IdeWindowScheme = 'light' | 'dark';

/** 窗口初始背景色（与渲染层主题画布色一致，避免首帧闪暗/闪白） */
const IDE_WINDOW_BACKGROUND: Record<IdeWindowScheme, string> = {
  light: '#e8edf5',
  dark: '#11171c',
};

/** 读取持久化设置中的 UI 外观域（未保存过时为空对象） */
const readIdeUiSettings = (): Record<string, unknown> => {
  try {
    const stored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
      | { ui?: Record<string, unknown> }
      | undefined;
    return stored?.ui ?? {};
  } catch {
    return {};
  }
};

/** 读取设置中的配色模式（非法值回落 system） */
const readIdeColorMode = (ui: Record<string, unknown>): 'light' | 'dark' | 'system' => {
  const raw = ui.colorMode;
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system';
};

/** 解析窗口初始配色方案（system 跟随系统深浅色） */
const resolveIdeWindowScheme = (colorMode: 'light' | 'dark' | 'system'): IdeWindowScheme => {
  if (colorMode === 'light' || colorMode === 'dark') {
    return colorMode;
  }
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
};

/** 序列化初始主题参数（渲染层 readInitialWindowThemeSnapshot 按 search 段解析） */
const serializeIdeWindowTheme = (
  colorMode: 'light' | 'dark' | 'system',
  scheme: IdeWindowScheme,
  ui: Record<string, unknown>,
): string => JSON.stringify({ colorMode, scheme, ui });

/**
 * 构造窗口初始主题快照参数（供 IDE 之外的独立窗口复用，保证首帧配色一致）。
 * @returns 序列化后的 initialWindowTheme 查询值
 */
function buildInitialWindowThemeParam(): string {
  const uiSettings = readIdeUiSettings();
  const colorMode = readIdeColorMode(uiSettings);
  return serializeIdeWindowTheme(colorMode, resolveIdeWindowScheme(colorMode), uiSettings);
}

/** IDE 窗口实例集合 */
const ideWins = new Set<BrowserWindow>();

// IDE 窗口图标路径
const ideIconPath = path.join(
  appPath,
  isDevelopment ? './assets/ide.png' : '../assets/ide.png',
);

/**
 * 生成 IDE 页面访问地址
 * 统一走 HTTP：dev 由 Vite 提供，打包态由 nodeServer 静态托管打包产物
 * （页面 origin 必须是 http，插件客户端的相对请求与同域语义才成立）
 */
const createIdeUrl = (params?: IdeOpenWindowParams): string => {
  const baseUrl = resolveIdePackagePageUrl('ide');

  if (!params?.projectPath && !params?.filePath && !params?.jump) {
    return baseUrl;
  }

  const url = new URL(baseUrl);

  if (params.projectPath) {
    url.searchParams.set('projectPath', params.projectPath);
  }

  if (params.filePath) {
    url.searchParams.set('filePath', params.filePath);
  }

  // info 跨界面跳转意图随首帧 URL 传入，渲染层启动即可定位到目标会话
  if (params.jump) {
    url.searchParams.set('jump', JSON.stringify(params.jump));
  }

  return url.toString();
};

/** 创建 IDE 窗口 */
function createIdeWin(params?: IdeOpenWindowParams): BrowserWindow {
  // info 依据持久化设置解析初始主题，首帧即正确深浅色（欢迎页不再闪暗色）
  const uiSettings = readIdeUiSettings();
  const colorMode = readIdeColorMode(uiSettings);
  const scheme = resolveIdeWindowScheme(colorMode);
  const ideWin = new BrowserWindow({
    title: 'coding agent',
    icon: ideIconPath,
    show: false,
    width: 1200,
    height: 800,
    minWidth: IDE_WIN_MIN_WIDTH,
    minHeight: IDE_WIN_MIN_HEIGHT,
    frame: false,
    resizable: true,
    movable: true,
    backgroundColor: IDE_WINDOW_BACKGROUND[scheme],
    webPreferences: {
      webSecurity: true,
      devTools: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      sandbox: false,
      webviewTag: true,
      // info ide 布局窗口常驻后台被遮挡时仍需保持 RPC/轮询实时性，禁用后台节流
      backgroundThrottling: false,
      preload: PreloadPath,
    },
  });

  ideWins.add(ideWin);
  // info 登记共享纹理呈现窗口（CUA 应用预览经该窗口渲染）
  trackSharedTextureWindow(ideWin);
  // info 注册 async 宿主窗口身份，async 独立窗口通道凭 yunaWinId 定位窗口
  const yunaWinId = registerYunaHostWindow(ideWin);
  // info 挂载未保存修改关闭确认（渲染层 beforeunload 拦截时弹窗兜底）
  attachPreventUnloadConfirm(ideWin);
  // info 开机动画闸门：本次应用运行仅首个 IDE 窗口携带放行参数，其余窗口不再播放
  const bootAnimParam = claimBootAnimPlayback() ? '1' : '0';
  /**
   * 构造窗口地址
   *
   * 每次加载都重算基址：打包态页面由 nodeServer 提供，若窗口先于服务监听创建，
   * 重试时会收敛到实际监听端口（端口回退到 +1 时同样成立）。
   */
  const buildIdeWinUrl = (): string => {
    const url = new URL(createIdeUrl(params));
    url.searchParams.set('yunaWinId', yunaWinId);
    // info 携带初始主题快照，渲染层首帧按此应用配色与外观字段
    url.searchParams.set(
      'initialWindowTheme',
      serializeIdeWindowTheme(colorMode, scheme, uiSettings),
    );
    url.searchParams.set(BOOT_ANIM_URL_PARAM, bootAnimParam);
    return url.toString();
  };
  // info 加载恢复：network service 崩溃等导致 loadURL 永不落定时按有限重试兜底，避免窗口永卡 about:blank
  // info 打包态页面由 nodeServer 提供：首次加载先等服务就绪，否则会落到错误页（错误页同样触发 ready-to-show）
  // 本次尝试的主框架是否已失败（失败页不得计入就绪）
  let attemptFailed = false;
  const loadIdePage = async (): Promise<void> => {
    attemptFailed = false;
    await waitForIdePageOrigin();
    await ideWin.loadURL(buildIdeWinUrl());
  };
  const loadRecovery = createIdeLoadRecoveryController(
    {
      isDestroyed: () => ideWin.isDestroyed(),
      showWindow: () => {
        if (!ideWin.isDestroyed() && !ideWin.isVisible()) {
          ideWin.show();
          ideWin.focus();
        }
      },
    },
    () => {
      void loadIdePage().catch(() => loadRecovery.notifyFailure());
    },
  );
  loadRecovery.attempt();
  // info 主框架加载失败（错误页）不得视为就绪：接入恢复链，避免错误页把重试链提前终结
  // info 就绪判定以 did-finish-load 且本次尝试未失败为准；ready-to-show 仅负责显示窗口
  ideWin.webContents.on('did-fail-load', (_event, errorCode, _desc, _url, isMainFrame) => {
    // info ERR_ABORTED 属于正常导航打断，不计入失败
    if (!isMainFrame || errorCode === -3) {
      return;
    }
    attemptFailed = true;
    loadRecovery.notifyFailure();
  });
  ideWin.webContents.on('did-finish-load', () => {
    if (!attemptFailed) {
      loadRecovery.notifyReady();
    }
  });
  // info 启动后台市场刷新/更新检查（off 模式跳过，失败静默；不阻塞窗口显示）
  void import('../../aiRuntime/ide/plugins/PluginManagerService')
    .then((mod) => {
      mod.scheduleMarketplaceAutoUpdate();
      // info 启动插件目录监听：文件变更防抖后进入串行 HMR 事务
      mod.startPluginFsWatcher();
    })
    .catch(() => undefined);
  ideWin.once('ready-to-show', () => {
    ideWin.show();
    ideWin.focus();
  });
  ideWin.on('closed', () => {
    ideWins.delete(ideWin);
  });

  return ideWin;
}

/** 打开 IDE 窗口（单例复用：已有存活窗口时置前聚焦并推送打开参数，避免多窗口造成视图/状态分裂） */
function openIdeWin(params?: IdeOpenWindowParams): BrowserWindow {
  for (const win of ideWins) {
    if (!win.isDestroyed()) {
      if (win.isMinimized()) {
        win.restore();
      }
      win.show();
      win.focus();
      // info 复用窗口时 URL 参数无法生效，携带打开参数或跳转意图则推送渲染层
      if (params?.projectPath || params?.jump) {
        win.webContents.send(IpcMainKey.IdeWindowOpenParams, params);
      }
      return win;
    }
  }
  return createIdeWin(params);
}

/** 打开 IDE 调试窗口（复用单例，打开后自动附上独立 DevTools 便于调试） */
function openIdeWinForDebug(params?: IdeOpenWindowParams): BrowserWindow {
  const ideWin = openIdeWin(params);
  if (!ideWin.webContents.isDevToolsOpened()) {
    ideWin.webContents.openDevTools({ mode: 'detach' });
  }
  return ideWin;
}

/**
 * info 打开命令行参数中的组合工作区文件（second-instance / 通用入口）
 *
 * 有工作区文件时打开或复用 IDE 窗口挂载（openPath 自动路由组合工作区语义），
 * 返回 true 供调用方跳过主窗口的通用文件分发，避免 .yuna-workspace 被当作未知文件处理。
 */
function openIdeWinForWorkspaceFileArgv(argv: string[]): boolean {
  const wsFiles = extractWorkspaceFilePathsFromArgv(argv);
  if (wsFiles.length === 0) {
    return false;
  }
  // info 多文件取最后一个（与主窗口通用文件分发语义一致）
  openIdeWin({ projectPath: wsFiles[wsFiles.length - 1] });
  return true;
}

/** 获取当前调用方 IDE 窗口 */
function getCurrentIdeWin(webContents: Electron.WebContents): BrowserWindow | null {
  const targetWindow = BrowserWindow.fromWebContents(webContents);

  if (!targetWindow || targetWindow.isDestroyed() || !ideWins.has(targetWindow)) {
    return null;
  }

  return targetWindow;
}

/** 获取任一存活的 IDE 窗口 */
function getIdeWin(): BrowserWindow | undefined {
  for (const win of ideWins) {
    if (!win.isDestroyed()) {
      return win;
    }
  }
  return undefined;
}

/** 判断 IDE 窗口边界是否有效 */
function isValidIdeWindowBounds(bounds: IdeWindowBounds): boolean {
  return (
    Number.isFinite(bounds.x) &&
    Number.isFinite(bounds.y) &&
    Number.isFinite(bounds.width) &&
    Number.isFinite(bounds.height) &&
    bounds.width >= IDE_WIN_MIN_WIDTH &&
    bounds.height >= IDE_WIN_MIN_HEIGHT &&
    bounds.width <= IDE_WIN_MAX_WIDTH &&
    bounds.height <= IDE_WIN_MAX_HEIGHT
  );
}

/** 最小化当前 IDE 窗口 */
function minimizeCurrentIdeWin(webContents: Electron.WebContents): void {
  getCurrentIdeWin(webContents)?.minimize();
}

/** 切换当前 IDE 窗口最大化状态 */
function toggleMaximizeCurrentIdeWin(webContents: Electron.WebContents): boolean {
  const targetWindow = getCurrentIdeWin(webContents);

  if (!targetWindow) {
    return false;
  }

  if (targetWindow.isMaximized()) {
    targetWindow.unmaximize();
    return false;
  }

  targetWindow.maximize();
  return true;
}

/** 关闭当前 IDE 窗口 */
function closeCurrentIdeWin(webContents: Electron.WebContents): void {
  getCurrentIdeWin(webContents)?.close();
}

/** 获取当前 IDE 窗口最大化状态 */
function isCurrentIdeWinMaximized(webContents: Electron.WebContents): boolean {
  return getCurrentIdeWin(webContents)?.isMaximized() ?? false;
}

/** 获取当前 IDE 窗口边界 */
function getCurrentIdeWinBounds(webContents: Electron.WebContents): IdeWindowBounds | null {
  return getCurrentIdeWin(webContents)?.getBounds() ?? null;
}

/** 设置当前 IDE 窗口边界 */
function setCurrentIdeWinBounds(
  webContents: Electron.WebContents,
  bounds: IdeWindowBounds,
): void {
  const targetWindow = getCurrentIdeWin(webContents);

  if (!targetWindow || targetWindow.isMaximized() || !isValidIdeWindowBounds(bounds)) {
    return;
  }

  targetWindow.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: Math.max(bounds.width, IDE_WIN_MIN_WIDTH),
    height: Math.max(bounds.height, IDE_WIN_MIN_HEIGHT),
  });
}

export {
  buildInitialWindowThemeParam,
  closeCurrentIdeWin,
  getCurrentIdeWinBounds,
  getIdeWin,
  isCurrentIdeWinMaximized,
  minimizeCurrentIdeWin,
  openIdeWin,
  openIdeWinForDebug,
  openIdeWinForWorkspaceFileArgv,
  setCurrentIdeWinBounds,
  toggleMaximizeCurrentIdeWin,
};
