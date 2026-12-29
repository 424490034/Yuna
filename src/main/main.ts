/* eslint-disable no-console */
/* eslint-disable @typescript-eslint/no-var-requires */
/**
 * Yuna
 *
 * 版权所有 (c) 2024 xuli
 *
 * https://github.com/424490034
 *
 * 本软件受中华人民共和国著作权法保护。
 * 未经授权，任何单位和个人不得复制、发行、表演、放映、广播、
 * 汇编、通过信息网络向公众传播本软件。
 *
 */
// info userData 环境隔离引导：必须置于所有 import 之前，先于业务模块与单实例锁执行
import './bootstrapUserData';
import path from 'path';
import fs from 'fs';
import {
  app,
  BrowserWindow,
  globalShortcut,
  shell,
  powerMonitor,
  screen,
  session,
  dialog,
  crashReporter,
} from 'electron';
import { initializeWebViewListener } from './utils/webview';
import { installGoogleLoginWebviewPolicy } from './utils/routerWin/ide/googleLoginPolicy';
// info AI 浏览器（Playwright over CDP）启动开关：注入 DevTools 调试端口（app ready 前设置才生效）
import { applyAiBrowserStartupSwitches } from './utils/aiRuntime/ide/browser/aiBrowserFlag';
import Store from 'electron-store';
import log from 'electron-log';
import { resolveHtmlPath } from './util';
import { appPath, isDevelopment, main } from './config/config';
import {
  clearDebugReadyFile,
  isDebugMode,
  isIdeOnlyDebugMode,
} from './utils/debugReady';
import { registerIpcRendererEvent } from './ipcRenderer';
import { ipcMainHandle } from './ipcRenderer/ipcMain';
import {
  applyHardwareAccelerationPreference,
  readStartupAppSettings,
} from './utils/appSettings/startup';
import {
  ensureExitConfirmation,
  registerWindowCloseBehavior,
  resetExitConfirmation,
  resolveStartupVisibility,
  setAppSettingsConfigProvider,
} from './utils/appSettings/runtime';
import { IpcMainKey, StoreStorageKey } from './consts';
import isAbsolute from 'is-absolute';
import { WindowRoute } from './config/window';
import { ElectronControlKey } from './utils/nodeServer/types/electron/control';
import { EXE_ICON_CACHE_PATH, LOG_PATH } from './config/folderAssets';
import { KnexDatabase } from './utils/sqlite3/knex';
// info agent/agent_channel 表建表注册（副作用加载：必须在 KnexDatabase.connect 前完成静态加载）
import './utils/nodeServer/store/ai/agentStore';
import { applyFfmpegRuntimePaths } from './utils/node/ffmpegRuntimeApply';
import { processErrorListen } from './utils/logger';
import { createShutdownGate } from './utils/shutdownGateWiring';
import { isByteStringHeaderError } from './utils/httpHeaderSafety';
import {
  ProtocolIngressQueue,
  isTorrentFilePath,
  readTorrentFilePayload,
  type ProtocolIngress,
} from './utils/aria2/core/ProtocolManager';
import {
  flushQuickStartPending,
  handleQuickStartArgv,
  initQuickStart,
} from './utils/quickStart';
// info MCP 协议安装处理
import {
  flushPendingMcpUrls,
  handleMcpArgv,
  initMcpProtocolHandler,
} from './utils/aiRuntime/mcp/mcpProtocolHandler';
import {
  createMainWindowFocusState,
  requestSecondInstanceFocus,
  consumeMainWindowReady,
  createSignalQuitHandler,
} from './utils/openclaw/main';
import {
  ensureAria2ApplicationLoaded,
  getLoadedAria2Application,
  loadMainLazyModuleSafely,
  mainLazyModules,
  type MainLazyModuleFailure,
} from './utils/startup/mainLazyModules';
import {
  createStartupCoordinator,
  resolveStartupDeferralMode,
  type StartupCoordinator,
  type StartupRetryPolicy,
  type StartupTask,
  type StartupTaskState,
} from './utils/startup/startupCoordinator';
import { createStartupIdleGate } from './utils/startup/startupIdle';
import { waitForWindowVisible } from './utils/startup/windowVisibleGate';
import { registerPetThemeIpc } from './utils/petDesktop/petThemeBridge';

/** 就绪阶段延迟模块加载失败日志（失败不阻断主窗口创建） */
const logReadyStageModuleFailure = (failure: MainLazyModuleFailure): void => {
  log.warn(`[startup] 就绪阶段延迟模块加载失败: ${failure.id}`, failure.error);
};

// info 桌宠主题 IPC 早注册：主窗口先于桌宠窗口上报主题时也能缓存
registerPetThemeIpc();

// info 启动阶段打点：入口模块求值时的进程 uptime，用于区分 Electron 启动 / 模块求值 / app ready 各段耗时
// info 主进程 bundle 最顶部（vite banner）写入的进程 uptime，用来把 Electron 启动与静态依赖求值分开
const mainBundleUptimeMs =
  (globalThis as { __YUNA_MAIN_BUNDLE_UPTIME_MS?: number }).__YUNA_MAIN_BUNDLE_UPTIME_MS;
const mainEntryUptimeMs = Math.round(process.uptime() * 1000);

// info 就绪阶段须在页面加载前完成注册的延迟模块：模块求值期即并行预载，失败降级为 null
const readyStageLazyModulesPromise = Promise.all([
  loadMainLazyModuleSafely({
    id: 'observability',
    load: mainLazyModules.observability.load,
    onFailure: logReadyStageModuleFailure,
  }),
  loadMainLazyModuleSafely({
    id: 'download-cli-integration',
    load: mainLazyModules.downloadCliIntegration.load,
    onFailure: logReadyStageModuleFailure,
  }),
  loadMainLazyModuleSafely({
    id: 'ext-host-node-process',
    load: mainLazyModules.extHostNodeProcess.load,
    onFailure: logReadyStageModuleFailure,
  }),
  loadMainLazyModuleSafely({
    id: 'lsp-diagnostics-push',
    load: mainLazyModules.lspDiagnosticsPush.load,
    onFailure: logReadyStageModuleFailure,
  }),
  loadMainLazyModuleSafely({
    id: 'edge-ipc-bridge',
    load: mainLazyModules.edgeIpcBridge.load,
    onFailure: logReadyStageModuleFailure,
  }),
  loadMainLazyModuleSafely({
    id: 'edge-view-registry',
    load: mainLazyModules.edgeViewRegistry.load,
    onFailure: logReadyStageModuleFailure,
  }),
]);

(process as unknown as NodeJS.Process).env.ELECTRON_DISABLE_SECURITY_WARNINGS =
  'true';
// info 主进程/渲染进程/工具进程 native crash 本地转储（不上传）；
// info 用于排查 Edge WebContentsView 场景 exit 4294930435 崩溃，产出 <userData>/crashDumps 下的 .dmp
app.commandLine.appendSwitch('force-color-profile', 'srgb');
// info 反指纹基线：抑制 Chromium AutomationControlled/webdriver 信号（内置浏览器反检测，须在 app ready 前设置）
app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');
// info 主进程 V8 堆上限兜底：扩展注册链路会把扩展文件内容经 nodeServer 传输（单次响应可达数 MB），
// info 大批量/大体积扩展（实测 321MB 的扩展）会触发 V8 Zone 分配失败而整进程 OOM 退出。
// info 抬高上限只降低概率，真正防线是「不把巨型扩展整批读进内存」（扩展文件按需懒加载：宿主只取入口点，其余按需读）。
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=8192');
// info AI 浏览器自动化（Playwright over CDP）：注入 remote-debugging-port=0（OS 随机分配），
// info 启动后由 playwrightBridge 从 <userData>/DevToolsActivePort 读取实际端口（仅监听 127.0.0.1）
applyAiBrowserStartupSwitches();
// info 按应用设置决定是否启用硬件加速，诊断开关 YUNA_DISABLE_GPU=1 优先禁用
const hardwareAccelerationEnabled = applyHardwareAccelerationPreference();
if (process.env.YUNA_DISABLE_GPU === '1' && hardwareAccelerationEnabled) {
  app.disableHardwareAcceleration();
}
crashReporter.start({
  uploadToServer: false,
  compress: false,
  submitURL: '',
});

// 生产环境与开发环境使用不同的 AppUserModelId，避免 Windows 任务栏混叠
// 生产: org.erb.yuna → 关联安装路径的 yuna.exe
// 开发: org.erb.yuna.dev → 关联 node_modules 下的 electron.exe
app.setAppUserModelId(app.isPackaged ? 'org.erb.yuna' : 'org.erb.yuna.dev');

// info 应用设置运行时读取配置管理器，供托盘与退出流程使用
setAppSettingsConfigProvider(
  () => getLoadedAria2Application()?.Aria2Application.configManager ?? null,
);

/**
 * 处理证书错误继续访问确认
 */
app.on(
  'certificate-error',
  (event, _webContents, url, error, certificate, callback, isMainFrame) => {
    event.preventDefault();

    if (isMainFrame === false) {
      callback(false);
      return;
    }

    const result = dialog.showMessageBoxSync({
      type: 'warning',
      title: '证书错误',
      message: '此网站的证书无效',
      detail: `${url}\n\n错误：${error}\n证书颁发给：${certificate.subjectName}\n\n继续访问可能存在安全风险。`,
      buttons: ['返回安全页面', '继续访问'],
      defaultId: 0,
      cancelId: 0,
    });

    callback(result === 1);
  },
);

// info 应用启动时的 FFmpeg 运行时路径；引擎后续安装完成时由 EngineManager 再次刷新
applyFfmpegRuntimePaths();

// info preload文件路径
// info preload 为注入通信函数 保证双向通信
// Vite 会将代码分包到 dist-electron/main/chunks/，导致 __dirname 层级不稳定
// 使用 appPath（开发=项目根目录，生产=app.asar根目录）来可靠定位 preload
export const PreloadPath = path.join(
  appPath,
  'dist-electron',
  'preload',
  'preload.js',
);

// info wallpaper路径（独立轻量入口，保留查询串承载 wallpaperId/pattern）
export const WallpaperPath = resolveHtmlPath(
  'wallpaper.html',
  WindowRoute.WallpaperRoute,
);

// info 截图路径（独立轻量入口）
export const ScreenshotsPath = resolveHtmlPath('screenshots.html');

// info 录屏路径（独立轻量入口）
export const RecorderFullPath = resolveHtmlPath('recorder-full.html');

// info KK 桌面助手路径（独立轻量入口）
export const KKDesktopPath = resolveHtmlPath('kk-desktop.html');

// info Edge 浏览器窗口路径
export const EdgeBrowserPath = resolveHtmlPath(
  'index.html',
  WindowRoute.EdgeBrowserRoute,
);

// info 终端集成窗口路径
export const TerminalIntegrationPath = resolveHtmlPath(
  'index.html',
  WindowRoute.TerminalIntegrationRoute,
);

// info Electron >= 42.11 下 dev 运行 app.isPackaged 可能为 true，packaged 路径需存在性校验
const resolveAssetsRoot = (): string => {
  if (app.isPackaged) {
    const packagedAssets = path.join(
      (process as unknown as NodeJS.Process).resourcesPath,
      'assets',
    );
    if (fs.existsSync(packagedAssets)) {
      return packagedAssets;
    }
  }
  return path.join(appPath, 'assets');
};

export const getAssetPath = (...paths: string[]): string => {
  const RESOURCES_PATH = resolveAssetsRoot();

  return path.join(RESOURCES_PATH, ...paths);
};

// info 调试专用：userData 重定向已通过 vite banner 注入到产物最顶部（见 vite.config.ts），
// info 必须先于所有业务模块求值，因为 electron-store 在模块顶层构造时即绑定 userData 路径。

// info 调试专用：启动时清理上次会话残留的就绪标记，退出时同步删除，
// info 保证 ready.json 存在即代表当前存在存活调试会话（配合 pnpm start:debug 使用）
if (isDebugMode()) {
  clearDebugReadyFile();
  app.on('will-quit', () => clearDebugReadyFile());
}

// info IDE 异步浏览器系统代理崩溃恢复：启动时若存在残留代理状态则还原用户设置
void (async () => {
  try {
    const { SystemProxy } = await import('./utils/aiRuntime/ide/browser/browserSystemProxy');
    if (SystemProxy.hasSavedState()) {
      await SystemProxy.disable();
    }
  } catch {
    /* 恢复失败不影响启动 */
  }
})();
app.on('will-quit', () => {
  void (async () => {
    try {
      const { SystemProxy } = await import('./utils/aiRuntime/ide/browser/browserSystemProxy');
      if (SystemProxy.hasSavedState()) {
        await SystemProxy.disable();
      }
    } catch {
      /* 退出清理失败忽略 */
    }
  })();
});

// info Super Agent 外部模块随 IDE 退出停机（未配置/未启动时为空操作）
app.on('will-quit', () => {
  void (async () => {
    try {
      const { shutdownSuperAgentService } = await import(
        './utils/superAgent/SuperAgentServiceRuntime'
      );
      await shutdownSuperAgentService();
    } catch {
      /* osa 未初始化时忽略 */
    }
  })();
});

// info 统一守护进程改由启动编排器在首帧后延后拉起（失败可重试，关闭时取消）

// info Filee 子进程收割：退出前终止 watch 常驻与运行中转换进程，防孤儿进程
app.on('will-quit', () => {
  void (async () => {
    try {
      const { killAllFileeProcesses } = await import('./utils/filee/FileeTaskManager');
      killAllFileeProcesses();
      const { killAllFileeEngineProcesses } = await import('./utils/filee/EngineManager');
      killAllFileeEngineProcesses();
    } catch {
      /* Filee 未初始化时忽略 */
    }
  })();
});

// 同步 CLI endpoint 文件：端口与 token 取 nodeServer 实际写入 electron-store 的值
const syncDownloadCliEndpoint = async (): Promise<void> => {
  const [{ store }, { writeDownloadCliEndpointFile }] = await Promise.all([
    mainLazyModules.basicsStore.load(),
    mainLazyModules.aria2CliEndpoint.load(),
  ]);
  const port = store.get<unknown>(StoreStorageKey.LocalServePort);
  if (typeof port !== 'number' || !Number.isInteger(port) || port <= 0) {
    return;
  }
  const token = store.get<unknown>(StoreStorageKey.Token);
  writeDownloadCliEndpointFile({
    userDataDir: app.getPath('userData'),
    port,
    token: typeof token === 'string' ? token : '',
  });
};

// 请求单实例锁
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  // 如果无法获取锁，则退出应用程序
  app.quit();
} else {
  initQuickStart();
  // info 初始化 MCP 协议安装监听
  initMcpProtocolHandler();
  // 创建主窗口
  app.on('ready', async () => {
    log.info(
      `[startup] app ready：进程 uptime ${Math.round(process.uptime() * 1000)}ms（bundle 起点 ${mainBundleUptimeMs ?? 'n/a'}ms，入口模块求值前 ${mainEntryUptimeMs}ms）`,
    );
    processErrorListen();
    // info 窗口渲染进程崩溃恢复（结构化日志 + 自动重载 + 反复崩溃提示）：
    // info 动态引入，避免与 yunaAppWindow（静态依赖 main.ts）形成静态循环依赖
    void import('./utils/routerWin/ide/rendererCrashRecovery')
      .then((mod) => mod.registerRendererCrashRecovery())
      .catch((error) => log.error('[RENDERER_CRASH] 注册失败:', error));
    // info 网络优化、分词表、语言支持、DAP/ACP 预热等非首屏能力改由启动编排器首帧后延后执行
    // info 启动性能看门狗：立即采样 heap/handles，之后低频 unref 定时器持续采样
    const [
      observability,
      downloadCli,
      extHost,
      lspPush,
      edgeBridge,
      edgeViews,
    ] = await readyStageLazyModulesPromise;
    observability?.startPerfWatchdog();
    // info 注册 Filee 转换任务通知：终态系统 toast + 壁纸窗口实时进度推送
    const { registerFileeTaskNotifier } = await import('./utils/filee/fileeTaskNotifier');
    registerFileeTaskNotifier();
    // info 初始化 WebView 监听器，必须在 app ready 之后调用，避免 session.defaultSession 不可用
    initializeWebViewListener();
    // info SA 群聊团队任务板 IPC（Team Core 唯一权威在 IDE 侧；只走 IPC 推送，不建 HTTP 长连接）
    try {
      const { registerSaTeamIpc } = await import('./utils/osa/serverHost/teamIpc');
      registerSaTeamIpc();
    } catch (e) {
      console.warn('[sa-team] register IPC failed:', e);
    }
    // info Google 登录强拦截：内嵌 webview 访问 Google 账号页改走系统浏览器（嵌入式登录被 Google 拒绝）
    installGoogleLoginWebviewPolicy();
    // info 注册下载中心 CLI 集成 IPC（CLI 状态、系统协议、扩展目录）
    downloadCli?.registerDownloadCliIntegrationIpc();
    // info 注册扩展宿主子进程通道 IPC，确保渲染层加载后 invoke 可命中
    extHost?.registerExtHostNodeIpc();
    // info LSP 诊断推送：语言服务器 publishDiagnostics 实时广播到全部窗口（渲染层落 markers）
    lspPush?.attachLspDiagnosticsPush();
    // info 预初始化 EdgeIpcBridge 单例，触发控制通道 handler 注册（register/unregister/navigation/destroy）
    // info 确保渲染进程 invoke('edge:register-session') 时 handler 已就绪
    edgeBridge?.getEdgeIpcBridge();
    // info 提前初始化 Edge 视图注册表：web-contents-created 钩子必须先于任何 webview 创建，
    // info 否则首个 agent 会话前创建的 webview 销毁时无法自动注销（视图丢失 → 组内目标失效）
    edgeViews?.getEdgeViewRegistry()?.initialize();
    if (isIdeOnlyDebugMode()) {
      // info IDE 专项调试会话：不创建主窗口，走独立调试链路初始化 IDE 窗口；
      // info 且自动拉起桌宠与主窗口管理逻辑（供 pnpm start:debug:ide 使用）
      await createIdeDebugSession();
    } else {
      // info 直接进入主窗口；下载中心使用须知与语言选择在下载中心内联展示
      // info 启动链异常必须可见：未捕获时会静默丢弃，表现为「窗口在但后台服务全没起来」
      log.info(
        `[startup] 准备创建主窗口：进程 uptime ${Math.round(process.uptime() * 1000)}ms`,
      );
      void createWindow().catch((error) => {
        log.error('[startup] 主窗口初始化失败:', error);
        console.error('[startup] 主窗口初始化失败:', error);
      });
    }
    // info 延迟拉起 GPT-SoVITS 本地服务，避免启动阶段抢占 GPU 显存
    void import('./utils/aiRuntime/inference/gptsovits/gptsovitsAutoStart')
      .then((m) => m.scheduleGptSovitsAutoStart())
      .catch(() => undefined);
    // info 文件关联首启：命令行携带 .yuna-workspace 文件时打开 IDE 窗口挂载
    // info（IDE 调试会话窗口已就绪时复用推送；无窗口时新建）
    const { openIdeWin, openIdeWinForWorkspaceFileArgv } =
      await mainLazyModules.ideWin.load();
    openIdeWinForWorkspaceFileArgv(process.argv);
    // info 消费原生宿主恢复参数：在启动 relay worker/daemon 前恢复选中会话；无参数时保持原行为
    const { consumeRelayResumeLaunchArg } = await import(
      './utils/aiRuntime/ide/browser/v2/runtime'
    );
    await consumeRelayResumeLaunchArg({
      argv: process.argv,
      userDataDir: app.getPath('userData'),
      restore: async (sessionPath) => {
        const threadId = path.basename(sessionPath, path.extname(sessionPath));
        if (threadId.length > 0) {
          openIdeWin({ jump: { target: 'ide', threadId } });
        }
      },
    });
    // info 常用浏览器自动连接：延迟后台执行，不阻塞主窗口与 IDE 初始化
    const { scheduleBrowserRelayAutoConnect } =
      await mainLazyModules.browserRelayBoot.load();
    scheduleBrowserRelayAutoConnect();
  });
}

// 静态资源路径（同 resolveAssetsRoot：packaged 路径存在性校验，兼容 Electron >= 42.11 dev）
export const RESOURCES_PATH = resolveAssetsRoot();

let mainWindow: BrowserWindow | null = null;

// info 活跃启动编排器：应用关闭时统一取消尚未执行的延后任务
const activeStartupCoordinators: StartupCoordinator[] = [];

// info 后端服务是否已就绪（主进程内部状态）
// info 渲染进程通过 invoke 查询此状态，规避 backend:ready 推送早于渲染进程注册监听而丢失的竞态
let isBackendReady = false;

// info 下载中心系统入口队列：second-instance / open-url / open-file / argv 统一入队
const downloadIngressQueue = new ProtocolIngressQueue();

/** 判断是否为下载协议参数 */
const isDownloadProtocolArg = (arg: string): boolean =>
  /^(https?|ftp|magnet|yuna|mo|motrix):/i.test(arg) &&
  !arg.includes(`127.0.0.1:${Number(process.env.PORT) || 3000}`) &&
  !arg.includes(`localhost:${Number(process.env.PORT) || 3000}`);

/** 按命令行原始顺序将下载协议与种子文件入队 */
const enqueueDownloadIngressArgv = (argv: string[]): void => {
  argv.forEach((arg) => {
    if (isTorrentFilePath(arg)) {
      downloadIngressQueue.pushTorrentFile(arg);
      return;
    }
    if (isDownloadProtocolArg(arg)) {
      downloadIngressQueue.pushRaw(arg);
    }
  });
};

/** 显示并聚焦主窗口 */
const focusMainWindowForIngress = (): void => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
};

/** 将单条系统入口事件投递到渲染层 */
const deliverDownloadIngress = async (
  item: ProtocolIngress,
): Promise<void> => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (item.kind === 'rejected') {
    log.warn('[download-ingress] 拒绝系统入口事件:', item.reason);
    return;
  }
  focusMainWindowForIngress();
  if (item.kind === 'torrent') {
    try {
      const payload = await readTorrentFilePayload(item.filePath);
      if (!payload) {
        log.warn('[download-ingress] 忽略无效种子文件:', item.filePath);
        return;
      }
      mainWindow.webContents.send(IpcMainKey.DownloadCenterIngress, {
        kind: 'torrent',
        file: payload,
      });
    } catch (error) {
      log.warn('[download-ingress] 读取种子文件失败:', error);
    }
    return;
  }
  mainWindow.webContents.send(IpcMainKey.DownloadCenterIngress, item);
};

// info 渲染层下载中心挂载后主动通知主进程，之后队列按序消费
ipcMainHandle(IpcMainKey.DownloadCenterIngressReady, () => {
  downloadIngressQueue.setConsumer(deliverDownloadIngress);
});

// info 注册后端就绪状态查询处理器（主进程加载即注册，确保渲染进程任意时刻 invoke 均可得到结果）
ipcMainHandle(IpcMainKey.BackendIsReady, () => isBackendReady);

// 主窗口焦点状态，用于处理第二个实例启动时的窗口聚焦
const mainWindowFocusState = createMainWindowFocusState();

// 信号退出处理器，用于处理 SIGINT/SIGTERM 信号
const requestQuitOnSignal = createSignalQuitHandler({
  logInfo: (message) => log.info(message),
  requestQuit: () => app.quit(),
});

// 注册信号处理器
process.once('SIGINT', () => requestQuitOnSignal('SIGINT'));
process.once('SIGTERM', () => requestQuitOnSignal('SIGTERM'));

// info 全局兜底：非 Latin-1 头值异常不得掀翻主进程。
// info 该异常抛在 Electron net 模块内部的同步构造路径上（SimpleURLLoaderWrapper →
// info ClientRequest → Headers.set），业务层无法 try/catch，只能冒泡为未捕获异常。
// info 开发态 electronmon 会在 uncaughtException 里弹模态框并阻塞事件循环，表现为窗口无响应、
// info DevTools 端点零字节超时。
// info 这里用 setUncaughtExceptionCaptureCallback 而非 on('uncaughtException')：前者会完全取代
// info 事件派发（'uncaughtException' 不再触发），而后者无法阻止同批次已快照的其他监听器执行。
process.setUncaughtExceptionCaptureCallback((err) => {
  if (isByteStringHeaderError(err)) {
    // info 请求头脏数据只应让该请求失败，不应中断整个主进程
    log.error('ByteString 头值异常（已忽略，不中断主进程）:', err);
    return;
  }
  // info 其余异常：网络中断静默忽略；其余落盘但不退出
  // info 不退出是刻意的——开发态原先由 electronmon 异步弹框后才退出，
  // info 同步退出会让尚未完成初始化的窗口直接消失，反而更难排查
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'ECONNRESET' || code === 'EPIPE' || code === 'ECONNABORTED') {
    return; // info 静默忽略网络中断
  }
  log.error('uncaughtException:', err);
});

// info 全局兜底：网络代理中断（ECONNRESET/EPIPE等）不应导致主进程崩溃
process.on('uncaughtException', (err) => {
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'ECONNRESET' || code === 'EPIPE' || code === 'ECONNABORTED') {
    return; // info 静默忽略网络中断
  }
  // info 落文件日志：打包版无 console，仅 console.error 会丢失现场
  log.error('uncaughtException:', err);
});

// info 未处理的 Promise rejection 落文件日志（默认会冒泡为未捕获异常，需保留现场便于排障）
process.on('unhandledRejection', (reason) => {
  log.error('unhandledRejection:', reason);
});

if ((process as unknown as NodeJS.Process).env.NODE_ENV === 'production') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sourceMapSupport = require('source-map-support');
  sourceMapSupport.install();
}

const isDebug =
  (process as unknown as NodeJS.Process).env.NODE_ENV === 'development' ||
  (process as unknown as NodeJS.Process).env.DEBUG_PROD === 'true';

if (isDebug) {
  import('electron-debug').then((mod) => {
    const debug = (mod as unknown as { default: () => void }).default;
    debug();
  });
}

// info 启动时清理遗留 pending 消息（崩溃/强退后残留的 assistant 占位符）
// info 直接走 SqliteBackend 持久化层，保持原崩溃恢复语义且不依赖已退役的流式执行链
const reconcileStalePendingMessages = async (): Promise<void> => {
  const { getSqliteBackend } = await mainLazyModules.coreSession.load();
  const backend = getSqliteBackend();
  const staleIds = await backend.findPendingMessages();
  if (staleIds.length === 0) return;
  await backend.markMessagesError(staleIds);
  log.info(`[CrashRecovery] 已清理遗留 pending 消息: ${staleIds.length} 条`);
};

/** 初始化主进程 OTel tracer：主窗口与 IDE 调试会话共用，失败仅告警不阻断启动 */
const initializeAppTrace = async (): Promise<void> => {
  try {
    const traceRootDir = path.join(LOG_PATH, 'aiTrace');
    const {
      TraceStorageService,
      LocalTraceWindowSink,
      observabilitySinks,
      getNodeTraceService,
    } = await mainLazyModules.observability.load();
    const traceStorageService = new TraceStorageService(traceRootDir);
    const localTraceWindowSink = new LocalTraceWindowSink(traceStorageService);
    observabilitySinks.register(localTraceWindowSink);
    const nodeTraceService = getNodeTraceService(traceStorageService);
    await nodeTraceService.init();
  } catch (err) {
    log.warn(
      '[main] OTel tracer 初始化失败（非阻断）:',
      err instanceof Error ? err.message : String(err),
    );
  }
};

/** 启动本地下载桥（失败仅告警，不阻断启动） */
const startDownloadBridgeSafely = async (): Promise<void> => {
  try {
    const { startDownloadBridge } = await mainLazyModules.downloadBridge.load();
    await startDownloadBridge();
  } catch (err) {
    log.warn(
      '[DownloadBridge] 启动失败:',
      err instanceof Error ? err.message : String(err),
    );
  }
};

/** 启动时崩溃恢复：清理遗留 pending 消息（DB 就绪后时序安全，失败仅告警） */
const reconcileStalePendingMessagesSafely = async (): Promise<void> => {
  try {
    await reconcileStalePendingMessages();
  } catch (err) {
    log.warn(
      '[CrashRecovery] 崩溃恢复跳过:',
      err instanceof Error ? err.message : String(err),
    );
  }
};

/** 知识库启动恢复：将中断的索引项标记为失败（失败仅告警） */
const runKnowledgeStartupRecovery = async (): Promise<void> => {
  try {
    const { KnowledgeStartupRecovery } =
      await mainLazyModules.knowledgeStartupRecovery.load();
    const recoveryResult = await KnowledgeStartupRecovery.run();
    if (recoveryResult.total > 0) {
      log.info(
        `[KnowledgeStartupRecovery] 完成: ${recoveryResult.recovered}/${recoveryResult.total} 项已恢复`,
      );
    }
  } catch (err) {
    log.warn(
      '[KnowledgeStartupRecovery] 知识库恢复跳过:',
      err instanceof Error ? err.message : String(err),
    );
  }
};

/** 知识库任务队列恢复：标记中断任务并启动处理循环（失败仅告警） */
const recoverKnowledgeJobs = async (): Promise<void> => {
  try {
    const { jobManager } = await mainLazyModules.repositoryJobManager.load();
    await jobManager.recoverJobs();
    jobManager.startProcessing();
  } catch (err) {
    log.warn(
      '[JobManager] 任务队列恢复跳过:',
      err instanceof Error ? err.message : String(err),
    );
  }
};

/** 知识库搜索服务生命周期初始化（失败仅告警） */
const initializeKnowledgeSearchService = async (): Promise<void> => {
  try {
    const { KnowledgeSearchService } =
      await mainLazyModules.knowledgeSearchService.load();
    await KnowledgeSearchService.init();
  } catch (err) {
    log.warn(
      '[KnowledgeSearchService] 初始化跳过:',
      err instanceof Error ? err.message : String(err),
    );
  }
};

/** 二进制文件管理服务初始化（失败仅告警） */
const initializeBinaryManager = async (): Promise<void> => {
  try {
    const { initBinaryManager } = await mainLazyModules.binaryUnpacker.load();
    await initBinaryManager();
  } catch (err) {
    log.warn(
      '[BinaryManager] 初始化跳过:',
      err instanceof Error ? err.message : String(err),
    );
  }
};

/** 延后任务统一重试策略：最多两次，间隔 800ms */
const DEFERRED_TASK_RETRY: StartupRetryPolicy = {
  maxAttempts: 2,
  delayMs: 800,
};

/**
 * 窗口尾部可选初始化：单步失败只记录并跳过。
 * 托盘/剪贴板/菜单/更新器这类装饰性初始化失败，不应连带影响
 * 已经启动的延后阶段（本地模型网关、下载桥、知识库恢复等后台服务）。
 */
const runOptionalBootStep = async (
  name: string,
  run: () => Promise<void>,
): Promise<void> => {
  try {
    await run();
  } catch (error) {
    log.error(`[startup] 窗口初始化失败（已跳过）: ${name}`, error);
    console.error(`[startup] 窗口初始化失败（已跳过）: ${name}`, error);
  }
};

/** 统一守护进程启动（失败抛出，交由编排器重试） */
const startUnifiedDaemonTask = async (): Promise<void> => {
  const { startUnifiedDaemonForApp } = await import(
    './utils/aiRuntime/ide/services/daemon/unified/appRuntime'
  );
  await startUnifiedDaemonForApp();
  log.info('[daemon] 统一守护进程已就绪');
};

/** 启动恢复本地模型 FFmpeg 运行时路径（整合包/下载登记不跨进程，重启后需重新登记） */
const restoreLocalModelFfmpegTask = async (): Promise<void> => {
  const { applyLocalModelFfmpegRuntime } = await import(
    './utils/node/ffmpegLocalModelRuntime'
  );
  const applied = applyLocalModelFfmpegRuntime();
  log.info(`[ffmpeg] 运行时路径恢复：${applied.ffmpegPath}`);
};

/** 网络优化预热（内部容错，失败不影响后续任务） */
const warmupNetworkTask = async (): Promise<void> => {
  const { warmupNetworkOptimization } = await mainLazyModules.uvEnv.load();
  await warmupNetworkOptimization();
};

/** 分词表预热（动态加载重型聊天模块，避免阻塞首帧） */
const warmupChatTokenizerTask = async (): Promise<void> => {
  const { warmupIdeChatTokenizer } = await import(
    './utils/aiRuntime/ide/chat/ideChatService'
  );
  warmupIdeChatTokenizer();
};

/** 语言支持启动加载（失败抛出，交由编排器重试） */
const loadLanguageSupportTask = async (): Promise<void> => {
  const { bootstrapLanguageSupportAt } =
    await mainLazyModules.languageSupportBootstrap.load();
  await bootstrapLanguageSupportAt(app.getPath('userData'));
};

/** DAP 状态事件推送接线 */
const startDapEventPublisherTask = async (): Promise<void> => {
  const { startDapEventPublisher } = await import(
    './utils/aiRuntime/ide/dap/dapEventPublisher'
  );
  startDapEventPublisher();
};

/** 编码 CLI ACP 广播与孤儿进程收割 */
const initCodeCliAcpTask = async (): Promise<void> => {
  const { initCodeCliAcp } = await import(
    './utils/nodeServer/server/ai/codeCliAcp'
  );
  await initCodeCliAcp();
};

/** 桌面快捷方式托盘扫描（内部去重与进度上报） */
const scanDesktopLnkTrayTask = async (): Promise<void> => {
  const { DesktopTrayLnk } = await mainLazyModules.desktopTrayLnk.load();
  await DesktopTrayLnk.init();
};

/** Gateway 自动启动（技能部署 + 插件安装 + Gateway 拉起） */
const startGatewayTask = async (win: BrowserWindow | null): Promise<void> => {
  // info 延后执行时窗口可能已关闭，仅向存活窗口回传 Gateway 错误
  const target = win && !win.isDestroyed() ? win : null;
  const { deploySkillsAndStartGateway } =
    await mainLazyModules.openclawStartup.load();
  await deploySkillsAndStartGateway(target);
};

/** 初始化 Super Agent 模块加载器：未配置模块时保持未配置，不启动后端 */
const startOsaServerTask = async (): Promise<void> => {
  const { startSuperAgentService } = await import(
    './utils/superAgent/SuperAgentServiceRuntime'
  );
  await startSuperAgentService();
  log.info('[super-agent-host] 模块加载器初始化完成（未配置时不会启动后端）');
};

/** 预热系统信息查询：WMI 耗时秒级，提前填充缓存避免首屏等待 */
const warmupSystemInfoTask = async (): Promise<void> => {
  const [{ default: getBasicsInfo }, { default: getBatteryInfo }, { default: getSystemInfo }] =
    await Promise.all([
      import('./utils/nodeServer/server/computer/basicsInfo'),
      import('./utils/nodeServer/server/computer/battery/info'),
      import('./utils/nodeServer/server/computer/system/info'),
    ]);
  // info 单项失败不影响其他预热项，失败结果不缓存
  await Promise.allSettled([getBasicsInfo(), getBatteryInfo(), getSystemInfo()]);
};

/**
 * 预热宿主 cordis 运行时：应用首帧后即后台启动（加载内置组合行与已装插件）。
 * 不预热时首次打开生态/插件设置页的 remoteCall 会同步触发全量启动，
 * 超过渲染层 30s 超时即报 ide-plugin-service-unreachable（冷启动竞态）。
 */
const warmupCordisRuntimeTask = async (): Promise<void> => {
  const { ensureCordisHostRuntimeStarted } = await import(
    './utils/aiRuntime/ide/plugins/cordis/cordisRuntime'
  );
  await ensureCordisHostRuntimeStarted();
};

/**
 * 构建主进程通用延后任务：daemon/Gateway/LSP/依赖扫描与预热统一在首帧后执行。
 * 顺序保证网络预热先于 Gateway、二进制依赖扫描先于 Gateway。
 */
// info 后台启动本地 LLM 服务：引擎握手/健康探测可达数秒，只启动不等待，避免独占延后任务链
const startLocalLlmServiceInBackground = async (): Promise<void> => {
  const { startLocalLlmService } = await import(
    './utils/localLlm/LocalLlmServiceRuntime'
  );
  const startedAt = Date.now();
  void startLocalLlmService()
    .then(() => {
      log.info(`[startup] 本地 LLM 服务后台初始化完成，用时 ${Date.now() - startedAt}ms`);
    })
    .catch((error) => {
      log.warn('[startup] 本地 LLM 服务后台初始化异常:', error);
    });
};

/**
 * 后台执行预热任务：不 await 完成，避免阻塞延后队列；
 * 失败按 DEFERRED_TASK_RETRY 重试后仅告警（预热失败不影响主流程）。
 * @param name 任务名（日志标识）
 * @param task 预热执行体
 */
const runWarmupInBackground = (name: string, task: () => Promise<void>): void => {
  const maxAttempts = Math.max(1, DEFERRED_TASK_RETRY.maxAttempts ?? 1);
  const retryDelayMs = Math.max(0, DEFERRED_TASK_RETRY.delayMs ?? 0);
  void (async () => {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await task();
        return;
      } catch (error) {
        if (attempt >= maxAttempts) {
          log.warn(`[startup] 后台预热 ${name} 失败:`, error);
          return;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }
  })();
};

/** create-program-folder 关键任务：打点区分延迟模块加载与目录初始化耗时 */
const createProgramFolderTask = async (): Promise<void> => {
  const startedAt = Date.now();
  const { createProgramFolder } = await mainLazyModules.programData.load();
  const loadedAt = Date.now();
  await createProgramFolder();
  log.info(
    `[startup] programData 阶段：load=${loadedAt - startedAt}ms，run=${Date.now() - loadedAt}ms`,
  );
};

const createSharedDeferredTasks = (
  win: BrowserWindow | null,
): StartupTask[] => [
  {
    // info 系统信息 WMI 查询秒级，是 computer 路由首屏长尾的主因：放到延后队列最前，
    // info 让首屏请求命中在途合流/缓存，不再排在网关、下载桥、知识库恢复等任务之后
    name: 'warmup-system-info',
    phase: 'deferred',
    // info 纯缓存预热：后台执行，不阻塞后续延后任务
    run: () => runWarmupInBackground('warmup-system-info', warmupSystemInfoTask),
  },
  { name: 'warmup-network', phase: 'deferred', run: warmupNetworkTask },
  {
    name: 'warmup-cordis-runtime',
    phase: 'deferred',
    // info 纯预热：后台执行，首次打开生态/插件页时命中同一在途启动 Promise
    run: () => runWarmupInBackground('warmup-cordis-runtime', warmupCordisRuntimeTask),
  },
  {
    name: 'warmup-chat-tokenizer',
    phase: 'deferred',
    run: warmupChatTokenizerTask,
  },
  {
    name: 'init-language-support',
    phase: 'deferred',
    run: loadLanguageSupportTask,
    retry: DEFERRED_TASK_RETRY,
  },
  {
    name: 'start-dap-event-publisher',
    phase: 'deferred',
    run: startDapEventPublisherTask,
  },
  { name: 'init-code-cli-acp', phase: 'deferred', run: initCodeCliAcpTask },
  {
    name: 'init-binary-manager',
    phase: 'deferred',
    run: initializeBinaryManager,
    retry: DEFERRED_TASK_RETRY,
  },
  {
    name: 'start-unified-daemon',
    phase: 'deferred',
    run: startUnifiedDaemonTask,
    retry: DEFERRED_TASK_RETRY,
  },
  { name: 'start-gateway', phase: 'deferred', run: () => startGatewayTask(win) },
  {
    name: 'start-osa-server',
    phase: 'deferred',
    run: startOsaServerTask,
    retry: DEFERRED_TASK_RETRY,
  },
  {
    name: 'scan-desktop-lnk-tray',
    phase: 'deferred',
    run: scanDesktopLnkTrayTask,
    retry: DEFERRED_TASK_RETRY,
  },
];

/**
 * 构建实时流与远端桥接 IPC 注册任务（主窗口与 IDE 调试会话共用）
 *
 * 含 PCM 流、MCP 状态、dsh 远端流与 CUA 共享纹理回执：IDE 调试会话若漏注册，
 * 客户端插件的远端流调用会报 No handler registered 且共享纹理回执无接收方。
 */
const createLiveStreamIpcTask = (): StartupTask => ({
  name: 'register-live-stream-ipc',
  phase: 'critical',
  run: async () => {
    // info PCM 流与 MCP 状态改走 IPC 推送，替代每窗口常驻 SSE 长连接
    const [{ registerPcmStreamIpc }, mcpStatus, dshRemoteStream, sharedTextureRuntime, discussionEvents, collabEvents, rendererMemory] = await Promise.all([
      import('./utils/aiRuntime/ide/voice/pcmStreamIpc'),
      import('./utils/nodeServer/server/ai/mcpStatusEvents'),
      import('./utils/aiRuntime/ide/plugins/cordis/dshRemoteStreamIpc'),
      import('./utils/sharedTexture/runtime'),
      import('./utils/nodeServer/utils/discussionEventsIpc'),
      import('./utils/nodeServer/utils/collabEventsIpc'),
      import('./utils/aiRuntime/perf/rendererMemoryTelemetry'),
    ]);
    registerPcmStreamIpc();
    mcpStatus.registerMcpStatusIpc();
    mcpStatus.initMcpStatusBroadcast();
    // info dsh 插件远端流（Host 服务 async generator）同样走 IPC 推送
    dshRemoteStream.registerDshRemoteStreamIpc();
    // info 语音讨论事件流与协作 guest 事件流改走 IPC 推送，消除渲染层常驻 SSE 占池
    discussionEvents.registerDiscussionEventsIpc();
    collabEvents.registerCollabEventsIpc();
    // info 渲染层内存遥测：窗口周期上报 → perf-watchdog 指标 + renderer_memory.log（OOM 崩溃回溯）
    rendererMemory.registerRendererMemoryIpc();
    // info CUA 共享纹理：渲染层导入回执 IPC 与窗口/GPU 生命周期清理
    sharedTextureRuntime.registerSharedTextureRuntime();
  },
});

/** 启动任务状态变更日志：延迟项可在日志中观测，不会变成孤儿 */
// info 启动任务耗时打点：记录每个任务开始时刻，完成/失败时输出持续毫秒数，供后续定位启动阻塞
const startupTaskStartedAt = new Map<string, number>();
const logStartupTaskStatus = (state: StartupTaskState): void => {
  if (state.status === 'running') {
    startupTaskStartedAt.set(state.name, Date.now());
    log.info(`[startup] 任务开始: ${state.name}（第 ${state.attempts} 次）`);
    return;
  }
  if (state.status === 'succeeded') {
    const startedAt = startupTaskStartedAt.get(state.name);
    startupTaskStartedAt.delete(state.name);
    const elapsedLabel = startedAt === undefined ? '' : `，用时 ${Date.now() - startedAt}ms`;
    log.info(`[startup] 任务完成: ${state.name}（尝试 ${state.attempts} 次${elapsedLabel}）`);
    return;
  }
  if (state.status === 'failed') {
    const startedAt = startupTaskStartedAt.get(state.name);
    startupTaskStartedAt.delete(state.name);
    const elapsedLabel = startedAt === undefined ? '' : `，用时 ${Date.now() - startedAt}ms`;
    log.warn(
      `[startup] 任务失败: ${state.name}（尝试 ${state.attempts} 次${elapsedLabel}）`,
      state.error,
    );
    return;
  }
  if (state.status === 'skipped') {
    startupTaskStartedAt.delete(state.name);
    log.info(`[startup] 任务已跳过: ${state.name}`);
  }
};

const createWindow = async () => {
  if (isDebug) {
    try {
      const reactDevtoolsPath = (process as unknown as NodeJS.Process).env
        .REACT_DEVTOOLS_PATH as string | undefined;
      if (reactDevtoolsPath) {
        await session.defaultSession.extensions.loadExtension(
          reactDevtoolsPath,
        );
      }
    } catch (e) {
      console.log(e);
    }
  }

  // info 并行预载下载引擎模块，窗口创建与页面加载期间完成，不阻塞首窗
  const aria2ApplicationReady = ensureAria2ApplicationLoaded();

  const getAssetResourcePath = (...paths: string[]): string => {
    return path.join(RESOURCES_PATH, ...paths);
  };

  // Windows 使用 ico 格式图标，其他平台使用 png 格式
  const appIconPath =
    process.platform === 'win32'
      ? getAssetResourcePath('icon.ico')
      : getAssetResourcePath('icon.png');

  // info 建窗阶段打点：把窗口实例创建、平台注册、历史会话归集各自耗时分开，定位 ready 前的主线程等待
  const windowCreateStartedAt = Date.now();
  mainWindow = new BrowserWindow({
    show: false,
    icon: appIconPath,
    ...main,
    webPreferences: {
      ...main.webPreferences,
      preload: PreloadPath,
    },
  });

  // info 捕获当前窗口引用，避免异步阶段模块级 mainWindow 被清空后访问失效
  const win = mainWindow;
  log.info(
    `[startup] 主窗口实例创建：${Date.now() - windowCreateStartedAt}ms，进程 uptime ${Math.round(process.uptime() * 1000)}ms`,
  );

  // info 主窗口登记为 yuna 平台窗口：终端 AI 抽屉发送 chat:send 后，
  // info ide-chat 流式/审批事件可凭 URL 中的 yunaWinId 定向投递回本窗口
  const platformWindowStartedAt = Date.now();
  const { registerYunaPlatformWindow } =
    await mainLazyModules.yunaAppWindow.load();
  const mainWindowUrl = registerYunaPlatformWindow(
    mainWindow,
    'host',
    resolveHtmlPath('index.html'),
  ).url;
  log.info(`[startup] 主窗口平台注册：${Date.now() - platformWindowStartedAt}ms`);

  // info 先注册 ready-to-show 事件，再 loadURL，确保能捕获到事件
  mainWindow.once('ready-to-show', async () => {
    if (!mainWindow) {
      throw new Error('"mainWindow" is not defined');
    }

    // info 等待并行预载完成，确保启动可见性配置可同步读取
    await aria2ApplicationReady;

    // 消费主窗口就绪动作，决定是显示还是聚焦
    const readyAction = consumeMainWindowReady(mainWindowFocusState);

    const argv = (process as unknown as NodeJS.Process).argv.slice(1);

    // 下载协议与种子文件先入队，渲染层就绪后按序消费
    enqueueDownloadIngressArgv(argv);

    // 如果命令行参数包含文件路径，则发送到主窗口（种子文件由下载中心入口消费）
    if (argv.length > 1) {
      const fileFilter = argv.filter((item) => {
        return (
          isAbsolute(item) &&
          item.indexOf('Yuna') === -1 &&
          !isTorrentFilePath(item)
        );
      });
      if (fileFilter.length > 0) {
        const { systemArgvHandout } = await mainLazyModules.fileType.load();
        const systemFileType = await systemArgvHandout(
          fileFilter[fileFilter.length - 1],
          argv,
        );
        if (
          (process as unknown as NodeJS.Process).env.NODE_ENV !== 'development'
        ) {
          mainWindow.webContents.send(IpcMainKey.FileOpened, [
            systemFileType,
            argv,
          ]);
        }
      }
    }

    await flushQuickStartPending(mainWindow);
    // info 刷新缓存的 MCP 协议安装链接
    await flushPendingMcpUrls(mainWindow);
    await handleQuickStartArgv(
      (process as unknown as NodeJS.Process).argv,
      mainWindow,
    );

    // info 根据第二个实例、命令行与配置决定窗口显示行为
    const visibility = resolveStartupVisibility({
      readyAction,
      argv: (process as unknown as NodeJS.Process).argv,
      envStartMinimized: Boolean(
        (process as unknown as NodeJS.Process).env.START_MINIMIZED,
      ),
      startMinimized: readStartupAppSettings().startMinimized,
    });
    if (visibility === 'focus') {
      // 有待处理的第二个实例聚焦请求，直接显示并聚焦
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
      log.info('[main] 主窗口就绪，执行延迟的第二个实例聚焦');
    } else if (visibility === 'minimize') {
      mainWindow.minimize();
    } else if (visibility === 'hide') {
      mainWindow.hide();
    } else {
      if (main.webPreferences.devTools && isDevelopment) {
        mainWindow.webContents.openDevTools();
      }
      mainWindow.show();
    }

    // info 检查是否默认开启桌面窗口（延迟模块失败不阻断主窗口）
    void mainLazyModules.desktopWindow
      .load()
      .then(({ initGameModeCheck }) => initGameModeCheck(true))
      .catch((error) => log.warn('[Wallpaper] 游戏模式检查初始化跳过:', error));

    // info 启动 Explorer 崩溃监控
    startExplorerCrashMonitor();

    void mainLazyModules.tray
      .load()
      .then(({ refreshTrayRegister }) => refreshTrayRegister())
      .catch((error) => log.warn('[Tray] 托盘刷新跳过:', error));

    // info 开发环境自动启动 IDE 调试窗口（附带 DevTools），隐藏启动时除外
    // if (
    //   isDevelopment &&
    //   (process as unknown as NodeJS.Process).argv.indexOf('--openAsHidden') < 0
    // ) {
    //   openIdeWinForDebug();
    // }

    if (!isDevelopment) {
      void mainLazyModules.screenshotWin
        .load()
        .then(({ initShotScreen }) => initShotScreen())
        .catch((error) => log.warn('[Screenshot] 截图初始化跳过:', error));
    }

    // info 应用每次启动 清理缓存数据
    void mainLazyModules.cacheStore
      .load()
      .then(({ StoreCacheManager }) => StoreCacheManager.cleanUpExpiredCache())
      .catch((error) => log.warn('[Cache] 过期缓存清理跳过:', error));

    // info 清理7天前日志文件
    void mainLazyModules.nodeUtils
      .load()
      .then(({ cleanExpiredLogs }) => cleanExpiredLogs())
      .catch((error) => log.warn('[Log] 过期日志清理跳过:', error));
  });

  // info 先加载页面（开机动画先出现），不等待历史会话归集期间的大模块加载：
  // info 此时 nodeServer 尚未启动，渲染层无法抢先读到正在迁移的快照，顺序安全
  mainWindow.loadURL(mainWindowUrl);
  log.info(`[startup] 页面开始加载：进程 uptime ${Math.round(process.uptime() * 1000)}ms`);

  // info 确保 yuna-ai 全局工作区目录，并把无法归属抽屉的历史会话归集到 legacy
  const legacyMigrationStartedAt = Date.now();
  try {
    const { migrateLegacyThreadsOnBoot } =
      await mainLazyModules.legacyThreadMigration.load();
    const legacyMigration = migrateLegacyThreadsOnBoot();
    if (legacyMigration.updated > 0) {
      log.info(
        `[YunaAi] 历史会话归集完成: 线程 ${legacyMigration.updated} 个，文件 ${legacyMigration.moved} 个`,
      );
    }
  } catch (err) {
    log.warn(
      '[YunaAi] 历史会话归集跳过:',
      err instanceof Error ? err.message : String(err),
    );
  }
  log.info(`[startup] 历史会话归集：${Date.now() - legacyMigrationStartedAt}ms`);

  /** Express 关闭函数（窗口关闭时释放端口） */
  let closeExpress: (() => void) | undefined;

  /** 标记后端关键链路就绪并通知渲染层（渲染层收到后关闭开机动画） */
  const announceBackendReady = async (): Promise<void> => {
    isBackendReady = true;
    // info 记录进程启动到后端关键链路就绪的耗时（P95 看门狗只取首次）
    const { recordStartupPerfSample } =
      await mainLazyModules.observability.load();
    recordStartupPerfSample(process.uptime() * 1000);
    log.info('[startup] 后端关键链路就绪，渲染层已放行');
    try {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send(IpcMainKey.BackendReady);
      }
    } catch {
      /* 窗口在就绪瞬间关闭时忽略推送 */
    }
  };

  // info 启动任务分两段：关键任务完成即放行首帧；后台恢复/扫描延后到窗口可见后执行。
  // info 设置 YUNA_STARTUP_STRICT=1 或 YUNA_STARTUP_DEFER=0 可回退到全量等待的旧行为。
  const startupTasks: StartupTask[] = [
    {
      name: 'create-program-folder',
      phase: 'critical',
      run: createProgramFolderTask,
    },
    {
      name: 'init-trace',
      phase: 'critical',
      run: initializeAppTrace,
    },
    {
      name: 'restore-local-model-ffmpeg',
      phase: 'critical',
      run: restoreLocalModelFfmpegTask,
    },
    {
      name: 'register-scan-progress-ipc',
      phase: 'critical',
      run: async () => {
        const { registerScanProgressIpc } =
          await mainLazyModules.desktopLnkScanProgress.load();
        registerScanProgressIpc();
      },
    },
    // info 主窗口与 IDE 调试会话共用实时流 IPC 注册任务
    createLiveStreamIpcTask(),
    {
      name: 'register-ipc-handlers',
      phase: 'critical',
      run: () => registerIpcRendererEvent(win),
    },
    {
      name: 'connect-database',
      phase: 'critical',
      run: () => KnexDatabase.connect(),
    },
    {
      name: 'start-express',
      phase: 'critical',
      run: async () => {
        const { openServe } = await mainLazyModules.nodeServer.load();
        closeExpress = await openServe(win);
      },
    },
    {
      // info 应用启动自动拉起已启用的本地模型网关
      name: 'start-local-model-gateways',
      phase: 'deferred',
      retry: DEFERRED_TASK_RETRY,
      run: async () => {
        const { startAllEnabledLocalModelGateways } = await import(
          './utils/aiRuntime/gateway/localGateway/LocalModelGatewayRegistry'
        );
        await startAllEnabledLocalModelGateways();
      },
    },
    {
      // info 初始化本地 LLM 服务：无配置或启动失败只进入快照与诊断，不阻断宿主启动
      name: 'start-local-llm-service',
      phase: 'deferred',
      run: startLocalLlmServiceInBackground,
    },
    {
      name: 'sync-download-cli-endpoint',
      phase: 'critical',
      run: syncDownloadCliEndpoint,
    },
    {
      name: 'start-download-bridge',
      phase: 'deferred',
      run: startDownloadBridgeSafely,
    },
    {
      name: 'reconcile-stale-pending-messages',
      phase: 'deferred',
      run: reconcileStalePendingMessagesSafely,
    },
    {
      name: 'knowledge-startup-recovery',
      phase: 'deferred',
      run: runKnowledgeStartupRecovery,
    },
    {
      name: 'init-goal-framework',
      phase: 'deferred',
      run: async () => {
        const { initGoalFrameworkOnBoot } =
          await mainLazyModules.goalBoot.load();
        await initGoalFrameworkOnBoot();
      },
    },
    {
      name: 'recover-knowledge-jobs',
      phase: 'deferred',
      run: recoverKnowledgeJobs,
    },
    {
      name: 'init-knowledge-search-service',
      phase: 'deferred',
      run: initializeKnowledgeSearchService,
    },
    // info daemon/Gateway/LSP/依赖扫描与预热统一延后到首帧后执行
    ...createSharedDeferredTasks(win),
  ];

  const startup = createStartupCoordinator({
    tasks: startupTasks,
    mode: resolveStartupDeferralMode(process.env),
    onReady: announceBackendReady,
    onTaskError: (task, error) => {
      log.warn(`[startup] 延后任务 ${task.name} 最终失败:`, error);
    },
    onTaskStatusChange: logStartupTaskStatus,
    // info 延后任务必须等窗口显示并越过首帧空闲期，避免后台恢复抢占首帧与首轮输入
    deferredStartGate: createStartupIdleGate(waitForWindowVisible(win)),
  });
  activeStartupCoordinators.push(startup);

  // info 关键链路就绪后立即放行渲染层；后台恢复紧随其后启动
  await startup.runCritical();

  // info 首帧已放行：立即启动延后阶段（内部仍等窗口可见 + 空闲闸门）。
  // info 放到窗口尾部初始化之前启动，避免托盘/剪贴板/菜单等可选步骤抛错或阻塞时，
  // info 把本地模型网关、下载桥、知识库恢复等后台服务一起拖死。
  /** 延后阶段启动时间（埋点用） */
  const mainDeferredStartedAt = Date.now();
  void startup.runDeferred().finally(() => {
    log.info(
      `[startup] 主窗口延后服务完成，用时 ${Date.now() - mainDeferredStartedAt}ms`,
    );
  });

  // info 进行注册快捷键
  await runOptionalBootStep('register-global-shortcut', async () => {
    const { mainGlobalShortcut } =
      await mainLazyModules.mainGlobalShortcut.load();
    mainGlobalShortcut(win);
  });

  // info 桌宠联动启动：后端就绪后按配置自动拉起桌宠窗口（配置默认关闭，不改变既有行为）
  try {
    const [{ getPetSettingsStore }, { openKKDesktopWin }] = await Promise.all([
      mainLazyModules.petSettingsStore.load(),
      mainLazyModules.kkDesktopWin.load(),
    ]);
    const petSettings = getPetSettingsStore().getSettings();
    if (petSettings.launchWithIde) {
      openKKDesktopWin();
    }
  } catch (err) {
    log.warn('[PetLaunch] 联动启动失败:', err instanceof Error ? err.message : String(err));
  }

  // 下载引擎在开发与生产环境统一初始化，确保下载中心打开即可用
  await runOptionalBootStep('init-aria2', async () => {
    const aria2Module = await ensureAria2ApplicationLoaded();
    aria2Module?.Aria2Application.init();
  });

  await runOptionalBootStep('init-clipboard', async () => {
    const { ClipboardManager } = await mainLazyModules.clipboardManager.load();
    ClipboardManager.getInstance();
  });

  await runOptionalBootStep('register-tray', async () => {
    const { handleRegisterTray } = await mainLazyModules.tray.load();
    await handleRegisterTray({
      mainWindow: mainWindow as BrowserWindow,
      assetsPath: RESOURCES_PATH,
      isBasics: true,
    });
  });

  // info 应用关闭行为：最小化到托盘或退出，并在需要时确认
  registerWindowCloseBehavior(mainWindow as BrowserWindow);

  mainWindow.on('closed', () => {
    // info 关闭窗口时取消尚未执行的延后任务，避免孤儿后台工作
    startup.cancel();
    /** 编排器在活跃列表中的下标 */
    const coordinatorIndex = activeStartupCoordinators.indexOf(startup);
    if (coordinatorIndex >= 0) {
      activeStartupCoordinators.splice(coordinatorIndex, 1);
    }
    // info 清除指定缓存数据（延迟模块失败不阻断窗口关闭）
    void mainLazyModules.formatControl
      .load()
      .then(({ FormatControlModel }) => FormatControlModel.clearFormatControl())
      .catch((error) => log.warn('[FormatControl] 清理跳过:', error));
    if (closeExpress) closeExpress();
    // info 服务停止后清理 endpoint，避免 CLI 读取失效端口
    void mainLazyModules.aria2CliEndpoint
      .load()
      .then(({ clearDownloadCliEndpointFile }) =>
        clearDownloadCliEndpointFile(app.getPath('userData')),
      )
      .catch((error) => log.warn('[CLI] endpoint 清理跳过:', error));
    void mainLazyModules.downloadBridge
      .load()
      .then(({ stopDownloadBridge }) => stopDownloadBridge())
      .catch((error) => log.warn('[DownloadBridge] 停止跳过:', error));

    // info 清理缓存文件夹下的所有文件
    void mainLazyModules.nodeUtils
      .load()
      .then(({ cleanCacheFolder }) => cleanCacheFolder())
      .catch((error) => log.warn('[Cache] 缓存目录清理跳过:', error));

    // info 窗口关闭后暂停消费，等待新窗口重新通知就绪
    downloadIngressQueue.setConsumer(null);
    mainWindow = null;
  });

  await runOptionalBootStep('build-menu', async () => {
    const { default: MenuBuilder } = await mainLazyModules.menuBuilder.load();
    const menuBuilder = new MenuBuilder(win);
    menuBuilder.buildMenu();
  });

  // Open urls in the user's browser
  mainWindow.webContents.setWindowOpenHandler((data) => {
    shell.openExternal(data.url);
    return { action: 'deny' };
  });

  await runOptionalBootStep('init-updater', async () => {
    // Remove this if the app does not use auto updates
    const { createAppUpdater } = await mainLazyModules.openclawUpdater.load();
    const updater = createAppUpdater();
    updater.setMainWindow(win);
    /* 启动后按 autoUpdate 设置自动检查一次（已打包且启用时），下载仍由用户确认 */
    updater.scheduleStartupAutoCheck();
    Store.initRenderer();
  });

  // remote.enable(mainWindow.webContents);
};

// info IDE 专属调试会话（YUNA_DEBUG_STARTUP=ide，配合 pnpm start:debug:ide 使用）：
// info 不创建主窗口，跳过托盘/全局快捷键/菜单/更新器/知识库恢复等主窗口链路，
// info 仅保留 IDE 窗口运行所需的最小后端链路（程序目录 + DB + nodeServer + trace + Gateway），
// info 降低自动化测试的启动开销；就绪标记写 ready-ide.json，可与 start:debug 主窗口会话并行
const createIdeDebugSession = async () => {
  // 与主窗口会话一致：开发调试态加载 React DevTools 扩展（失败不阻断）
  if (isDebug) {
    try {
      const reactDevtoolsPath = (process as unknown as NodeJS.Process).env
        .REACT_DEVTOOLS_PATH as string | undefined;
      if (reactDevtoolsPath) {
        await session.defaultSession.extensions.loadExtension(reactDevtoolsPath);
      }
    } catch (e) {
      console.log(e);
    }
  }

  // 创建 IDE 窗口（渲染层立即开始加载，与主窗口会话的 loadURL 时序保持一致）
  const { openIdeWin } = await mainLazyModules.ideWin.load();
  const ideWin = openIdeWin();
  /** Express 关闭函数（IDE 窗口关闭时释放端口） */
  let closeExpress: (() => void) | undefined;

  /** 标记后端关键链路就绪并通知 IDE 窗口（未监听该事件时无副作用） */
  const announceBackendReady = async (): Promise<void> => {
    isBackendReady = true;
    // info IDE 窗口同样记录启动耗时（看门狗只取进程内首次样本）
    const { recordStartupPerfSample } =
      await mainLazyModules.observability.load();
    recordStartupPerfSample(process.uptime() * 1000);
    log.info('[startup] IDE 后端关键链路就绪，渲染层已放行');
    try {
      if (!ideWin.isDestroyed() && !ideWin.webContents.isDestroyed()) {
        ideWin.webContents.send(IpcMainKey.BackendReady);
      }
    } catch {
      /* IDE 窗口在就绪瞬间关闭时忽略推送 */
    }
  };

  // info IDE 调试会话同样拆两段：关键链路就绪即放行，恢复/扫描延后到窗口可见后执行
  const startupTasks: StartupTask[] = [
    {
      name: 'register-ipc-handlers',
      phase: 'critical',
      run: () => registerIpcRendererEvent(ideWin),
    },
    {
      name: 'create-program-folder',
      phase: 'critical',
      run: createProgramFolderTask,
    },
    {
      name: 'init-trace',
      phase: 'critical',
      run: initializeAppTrace,
    },
    {
      name: 'restore-local-model-ffmpeg',
      phase: 'critical',
      run: restoreLocalModelFfmpegTask,
    },
    // info 与主窗口会话一致：注册实时流 IPC（dsh 远端流/共享纹理回执等）
    createLiveStreamIpcTask(),
    {
      name: 'connect-database',
      phase: 'critical',
      run: () => KnexDatabase.connect(),
    },
    {
      name: 'start-express',
      phase: 'critical',
      run: async () => {
        const { openServe } = await mainLazyModules.nodeServer.load();
        closeExpress = await openServe(ideWin);
      },
    },
    {
      // info IDE 调试会话同样在启动时拉起已启用的本地模型网关
      name: 'start-local-model-gateways',
      phase: 'deferred',
      retry: DEFERRED_TASK_RETRY,
      run: async () => {
        const { startAllEnabledLocalModelGateways } = await import(
          './utils/aiRuntime/gateway/localGateway/LocalModelGatewayRegistry'
        );
        await startAllEnabledLocalModelGateways();
      },
    },
    {
      // info 初始化本地 LLM 服务：无配置或启动失败只进入快照与诊断，不阻断宿主启动
      name: 'start-local-llm-service',
      phase: 'deferred',
      run: startLocalLlmServiceInBackground,
    },
    {
      // info IDE 调试会话同样初始化下载引擎，确保下载中心可用
      name: 'init-aria2',
      phase: 'deferred',
      retry: DEFERRED_TASK_RETRY,
      run: async () => {
        const aria2Module = await ensureAria2ApplicationLoaded();
        aria2Module?.Aria2Application.init();
      },
    },
    {
      name: 'sync-download-cli-endpoint',
      phase: 'critical',
      run: syncDownloadCliEndpoint,
    },
    {
      name: 'start-download-bridge',
      phase: 'deferred',
      run: startDownloadBridgeSafely,
    },
    {
      name: 'reconcile-stale-pending-messages',
      phase: 'deferred',
      run: reconcileStalePendingMessagesSafely,
    },
    {
      name: 'init-goal-framework',
      phase: 'deferred',
      run: async () => {
        const { initGoalFrameworkOnBoot } =
          await mainLazyModules.goalBoot.load();
        await initGoalFrameworkOnBoot();
      },
    },
    {
      // info IDE 同样运行知识库恢复与索引任务队列，避免 IDE 设置中的扫描/重建任务滞留
      name: 'knowledge-startup-recovery',
      phase: 'deferred',
      run: runKnowledgeStartupRecovery,
    },
    {
      name: 'recover-knowledge-jobs',
      phase: 'deferred',
      run: recoverKnowledgeJobs,
    },
    {
      name: 'init-knowledge-search-service',
      phase: 'deferred',
      run: initializeKnowledgeSearchService,
    },
    // info daemon/Gateway/LSP/依赖扫描与预热统一延后到首帧后执行
    ...createSharedDeferredTasks(null),
  ];

  const startup = createStartupCoordinator({
    tasks: startupTasks,
    mode: resolveStartupDeferralMode(process.env),
    onReady: announceBackendReady,
    onTaskError: (task, error) => {
      log.warn(`[startup] IDE 延后任务 ${task.name} 最终失败:`, error);
    },
    onTaskStatusChange: logStartupTaskStatus,
    // info 延后服务等窗口显示并越过首帧空闲期后再启动，避免后台恢复抢占首帧
    deferredStartGate: createStartupIdleGate(waitForWindowVisible(ideWin)),
  });
  activeStartupCoordinators.push(startup);

  // info 关键链路就绪后立即放行 IDE 渲染层；后台恢复紧随其后启动
  await startup.runCritical();

  // info 首帧已放行：立即启动延后阶段（内部仍等窗口可见 + 空闲闸门），
  // info 避免后续可选步骤抛错时把本地模型网关等后台服务一起拖死
  /** IDE 延后阶段启动时间（埋点用） */
  const ideDeferredStartedAt = Date.now();
  void startup.runDeferred().finally(() => {
    log.info(
      `[startup] IDE 延后服务完成，用时 ${Date.now() - ideDeferredStartedAt}ms`,
    );
  });

  // info 桌宠联动启动：IDE 调试会话后端就绪后按配置自动拉起桌宠窗口（配置默认关闭）
  try {
    const [{ getPetSettingsStore }, { openKKDesktopWin }] = await Promise.all([
      mainLazyModules.petSettingsStore.load(),
      mainLazyModules.kkDesktopWin.load(),
    ]);
    const petSettings = getPetSettingsStore().getSettings();
    if (petSettings.launchWithIde) {
      openKKDesktopWin();
    }
  } catch (err) {
    log.warn('[PetLaunch] 联动启动失败:', err instanceof Error ? err.message : String(err));
  }

  await runOptionalBootStep('init-renderer-store', async () => {
    Store.initRenderer();
  });

  // info IDE 窗口关闭时释放 Express 端口（IDE 菜单"退出"仅关 IDE 窗口时由 yunaQuitState 标记避免整应用退出）
  ideWin.on('closed', () => {
    // info 关闭窗口时取消尚未执行的延后任务，避免孤儿后台工作
    startup.cancel();
    /** 编排器在活跃列表中的下标 */
    const coordinatorIndex = activeStartupCoordinators.indexOf(startup);
    if (coordinatorIndex >= 0) {
      activeStartupCoordinators.splice(coordinatorIndex, 1);
    }
    if (closeExpress) closeExpress();
    // info IDE 专属会话关闭后同步清理 endpoint（延迟模块失败仅告警）
    void mainLazyModules.aria2CliEndpoint
      .load()
      .then(({ clearDownloadCliEndpointFile }) =>
        clearDownloadCliEndpointFile(app.getPath('userData')),
      )
      .catch((error) => log.warn('[CLI] endpoint 清理跳过:', error));
    void mainLazyModules.downloadBridge
      .load()
      .then(({ stopDownloadBridge }) => stopDownloadBridge())
      .catch((error) => log.warn('[DownloadBridge] 停止跳过:', error));
  });
};

// info 退出闸门：并发多次退出只执行一次排水；询问期间再次退出会跳过退出前钩子
const shutdownGate = createShutdownGate();

// info 既有退出清理（并发退出共用同一清理结果）
let shutdownCleanupPromise: Promise<void> | null = null;

// 执行既有退出清理（仅首次调用真正执行）
function runShutdownCleanupOnce(): Promise<void> {
  if (!shutdownCleanupPromise) {
    shutdownCleanupPromise = (async () => {
      try {
    // info 退出前取消全部启动编排器，阻止未执行的延后任务在关机过程中启动
    if (activeStartupCoordinators.length > 0) {
      log.info(
        `[shutdown] 取消 ${activeStartupCoordinators.length} 个启动编排器的延后任务`,
      );
      for (const coordinator of activeStartupCoordinators) {
        coordinator.cancel();
      }
      activeStartupCoordinators.length = 0;
    }

    // info 收敛 DSH 托管服务与插件运行时（终止进程树 + 触发插件清理）
    try {
      log.info('[shutdown] 收敛 DSH 托管服务与插件运行时');
      const { shutdownDshRuntime } = await import('./utils/aiRuntime/dshShutdown');
      await shutdownDshRuntime();
    } catch (dshErr) {
      log.error(`[shutdown] 收敛 DSH 托管服务与插件运行时失败: ${dshErr}`);
    }

    // info 代理文件快照异步合批队列退出兜底（排空未落盘的会话快照批次）
    try {
      const { flushAgentSnapshotService } = await import(
        './utils/aiRuntime/ide/chat/agentSnapshotService'
      );
      await flushAgentSnapshotService();
    } catch (flushErr) {
      log.error(`[shutdown] 排空代理文件快照队列失败: ${flushErr}`);
    }
    // info IDE 会话快照防抖落盘兜底（退出前强制刷盘，防挂起窗口丢失最近变更）
    try {
      const { flushIdeChatStore, flushSubAgentTranscripts } = await import(
        './utils/nodeServer/server/ideAsync/chatRpc'
      );
      flushIdeChatStore();
      await flushSubAgentTranscripts();
    } catch (flushErr) {
      log.error(`[shutdown] 刷新 IDE 会话快照失败: ${flushErr}`);
    }

    // info 用量统计退出兜底：强制落盘未写入数据并释放版本推送节流器挂起定时器
    try {
      const { flushIdeUsageStore } = await import(
        './utils/aiRuntime/ide/chat/usageStatsService'
      );
      const { disposeUsageStatsPush } = await import(
        './utils/aiRuntime/ide/stats/usageStatsPush'
      );
      flushIdeUsageStore();
      disposeUsageStatsPush();
    } catch (usageErr) {
      log.error(`[shutdown] 用量统计清理失败: ${usageErr}`);
    }

    // info 释放作用域设置运行态：关闭文件监听并丢弃内存快照
    try {
      const { disposeAllSettingsScopedRuntimes } = await import(
        './utils/aiRuntime/ide/settings/settingsScopedService'
      );
      disposeAllSettingsScopedRuntimes();
    } catch (scopedErr) {
      log.error(`[shutdown] 作用域设置清理失败: ${scopedErr}`);
    }

    // info 退出前终止全部调试会话，避免适配器与被调试进程孤儿化
    try {
      const { dapSessionManager } = await import(
        './utils/aiRuntime/ide/dap/dapSessionManager'
      );
      await dapSessionManager.terminateAll();
    } catch (dapErr) {
      log.error(`[shutdown] 终止调试会话失败: ${dapErr}`);
    }

    // info 编码 CLI ACP 会话收割（killOnDrop：全部 CLI 子进程强杀，防退出后残留）
    try {
      const { acpDisposeHandler } = await import(
        './utils/nodeServer/server/ai/codeCliAcp'
      );
      await acpDisposeHandler();
    } catch (acpErr) {
      log.warn(`[shutdown] ACP 会话收割失败: ${acpErr}`);
    }

    log.info('[shutdown] 停止性能检查');
    try {
      const { stopGameModeCheck } = await mainLazyModules.desktopWindow.load();
      stopGameModeCheck();
    } catch (modeErr) {
      log.warn(`[shutdown] 停止游戏模式检查跳过: ${modeErr}`);
    }

    log.info('[shutdown] 停止 Explorer 崩溃监控');
    stopExplorerCrashMonitor();

    log.info('[shutdown] 清理缓存');
    try {
      const { deleteFolderRecursive } = await mainLazyModules.nodeUtils.load();
      deleteFolderRecursive(EXE_ICON_CACHE_PATH);
    } catch (cacheErr) {
      log.warn(`[shutdown] 清理图标缓存跳过: ${cacheErr}`);
    }

    log.info('[shutdown] 断开数据库连接');
    await KnexDatabase.close();

    // info 关闭持久化记忆服务的 SQLite 连接（FTS5 索引库，独立于 KnexDatabase）
    // info 单独 try-catch 避免影响后续关闭流程
    try {
      log.info('[shutdown] 关闭 MemoryService SQLite 连接');
      const { MemoryService } = await mainLazyModules.coreMemory.load();
      MemoryService.close();
    } catch (memoryErr) {
      log.error(`[shutdown] 关闭 MemoryService 出错: ${memoryErr}`);
    }

    // info 停止知识库任务队列
    try {
      log.info('[shutdown] 停止知识库任务队列');
      const { jobManager } = await mainLazyModules.repositoryJobManager.load();
      jobManager.stopProcessing();
    } catch (jobErr) {
      log.error(`[shutdown] 停止知识库任务队列出错: ${jobErr}`);
    }

    // info 销毁知识库服务资源
    try {
      log.info('[shutdown] 销毁知识库搜索服务');
      const { KnowledgeSearchService } =
        await mainLazyModules.knowledgeSearchService.load();
      await KnowledgeSearchService.destroy();
    } catch (ksErr) {
      log.error(`[shutdown] 销毁知识库搜索服务出错: ${ksErr}`);
    }

    try {
      log.info('[shutdown] 销毁知识库存储');
      const { AIKnowledgeStore } = await mainLazyModules.aiKnowledgeStore.load();
      await AIKnowledgeStore.destroy();
    } catch (akErr) {
      log.error(`[shutdown] 销毁知识库存储出错: ${akErr}`);
    }

    // info 收敛统一守护进程：停止全部单位并确认进程消失，避免应用退出后残留后台进程
    try {
      log.info('[shutdown] 收敛统一守护进程');
      const { shutdownUnifiedDaemonForApp } = await import(
        './utils/aiRuntime/ide/services/daemon/unified/appRuntime'
      );
      await shutdownUnifiedDaemonForApp();
    } catch (daemonErr) {
      log.error(`[shutdown] 收敛统一守护进程失败: ${daemonErr}`);
    }

    log.info('[shutdown] 关闭 Aria2');
    const aria2Module = await ensureAria2ApplicationLoaded();
    if (aria2Module) {
      await aria2Module.Aria2Application.quit();
    }

    // info Edge 内核复位：释放仿真器/检查器等 wire 级资源，避免退出时拦截器残留
    try {
      log.info('[shutdown] 复位 Edge Playwright wire');
      const { resetEdgePlaywrightWire } =
        await import('./utils/aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire');
      resetEdgePlaywrightWire();
    } catch (edgeWireErr) {
      log.error(`[shutdown] 复位 Edge Playwright wire 出错: ${edgeWireErr}`);
    }

    // info 浏览器控制链路收尾：清空自动连接定时器、待回执命令与 CDP 桥接
    try {
      log.info('[shutdown] 释放浏览器控制链路');
      const { disposeBrowserRelayAutoConnect } =
        await mainLazyModules.browserRelayBoot.load();
      disposeBrowserRelayAutoConnect();
      const { disposeBrowserCommandChannel } = await import(
        './utils/aiRuntime/ide/browser/browserControl'
      );
      disposeBrowserCommandChannel();
      const { disposePlaywrightBridge } = await import(
        './utils/aiRuntime/ide/browser/playwrightBridge'
      );
      await disposePlaywrightBridge();
    } catch (browserErr) {
      log.error(`[shutdown] 释放浏览器控制链路出错: ${browserErr}`);
    }

    // info 停止性能看门狗，清理 heap/handles 采样定时器
    try {
      log.info('[shutdown] 停止性能看门狗');
      const { stopPerfWatchdog } = await mainLazyModules.observability.load();
      stopPerfWatchdog();
    } catch (perfErr) {
      log.error(`[shutdown] 停止性能看门狗出错: ${perfErr}`);
    }

    // info P0-OTel: 停止 OTel tracer（flush 未写入的 span）
    try {
      log.info('[shutdown] 停止 OTel tracer');
      const { getNodeTraceService } = await mainLazyModules.observability.load();
      await getNodeTraceService().shutdown();
    } catch (traceErr) {
      log.error(`[shutdown] 停止 OTel tracer 出错: ${traceErr}`);
    }

    // info 关闭 MCP 服务(断开所有连接 + 关闭内置 server)
    try {
      log.info('[shutdown] 关闭 MCP 服务');
      const { shutdownMcpService } =
        await import('./utils/aiRuntime/mcp/McpService');
      await shutdownMcpService();
      const { BuiltinMcpRegistry } =
        await import('./utils/aiRuntime/mcp/builtins/registry');
      await BuiltinMcpRegistry.shutdown();
    } catch (mcpErr) {
      log.error(`[shutdown] 关闭 MCP 出错: ${mcpErr}`);
    }

    // info L7: 释放 tool_exec worker（防止僵尸子进程）
    try {
      log.info('[shutdown] 释放 tool_exec worker');
      const { disposeToolExecRuntime } =
        await import('./utils/aiRuntime/core/tools/meta/toolExec');
      await disposeToolExecRuntime();
    } catch (toolExecErr) {
      log.error(`[shutdown] 释放 tool_exec worker 出错: ${toolExecErr}`);
    }

    // info 停止本地 LLM 服务并释放引擎进程树
    try {
      log.info('[shutdown] 停止本地 LLM 服务');
      const { shutdownLocalLlmService } = await import(
        './utils/localLlm/LocalLlmServiceRuntime'
      );
      await shutdownLocalLlmService();
    } catch (localLlmErr) {
      log.error(`[shutdown] 停止本地 LLM 服务出错: ${localLlmErr}`);
    }

    // info 停止 OpenClaw Gateway
    try {
      log.info('[shutdown] 停止 OpenClaw Gateway');
      const { getGatewayManager } =
        await mainLazyModules.gatewayInstance.load();
      const gatewayManager = getGatewayManager();
      const status = gatewayManager.getStatus();
      if (status.state !== 'stopped') {
        await gatewayManager.stop();
      }
    } catch (gatewayErr) {
      log.error(`[shutdown] 停止 Gateway 出错: ${gatewayErr}`);
    }

    try {
      log.info('[shutdown] 释放插件目录监听');
      const { closeAllPluginFsWatchers } = await import(
        './utils/aiRuntime/ide/plugins/pluginFsWatcher'
      );
      closeAllPluginFsWatchers();
    } catch (fsWatcherErr) {
      log.error(`[shutdown] 释放插件目录监听出错: ${fsWatcherErr}`);
    }

    try {
      log.info('[shutdown] 停止本地下载桥');
      const { stopDownloadBridge } =
        await mainLazyModules.downloadBridge.load();
      await stopDownloadBridge();
    } catch (bridgeErr) {
      log.error(`[shutdown] 停止本地下载桥出错: ${bridgeErr}`);
    }

    try {
      // info 退出时清理 CLI endpoint，避免残留 token 与失效端口
      const { clearDownloadCliEndpointFile } =
        await mainLazyModules.aria2CliEndpoint.load();
      clearDownloadCliEndpointFile(app.getPath('userData'));
    } catch (endpointErr) {
      log.error(`[shutdown] 清理 CLI endpoint 出错: ${endpointErr}`);
    }

    if (app.isReady()) {
      globalShortcut.unregisterAll();
      log.info('[shutdown] 快捷键已注销');
    }
      } catch (err) {
        log.error(`[shutdown] 关闭过程中出错: ${err}`);
      }
    })();
  }
  return shutdownCleanupPromise;
}

// 真正退出：移除本监听后调用 app.quit，避免再次进入退出闸门
function quitApplication(): void {
  app.removeAllListeners('before-quit');
  app.quit();
}

// 退出编排：退出前闸门 → 有序排水 → 既有清理 → 真正退出
async function handleBeforeQuit(): Promise<void> {
  // info 退出前确认：用户取消时保留应用与托盘
  const exitConfirmed = await ensureExitConfirmation();
  if (!exitConfirmed) {
    log.info('[shutdown] 用户取消退出');
    return;
  }
  const result = await shutdownGate.request();
  if (result.outcome === 'cancelled') {
    // info 已无任何窗口时不允许取消：否则应用会无界面驻留且无法再次触发退出
    if (BrowserWindow.getAllWindows().length === 0) {
      log.info('[shutdown] 无剩余窗口，忽略退出前钩子的取消请求');
    } else {
      log.info('[shutdown] 退出前钩子已取消本次退出');
      resetExitConfirmation();
      return;
    }
  }
  if (result.outcome === 'timeout') {
    // info 超时强制退出：跳过既有清理，避免继续阻塞窗口关闭
    log.error(`[shutdown] ${result.reason ?? '退出排水超时，强制退出'}`);
    app.removeAllListeners('before-quit');
    app.exit(1);
    return;
  }
  await runShutdownCleanupOnce();
  quitApplication();
}

// 监听应用退出前
app.on('before-quit', (event) => {
  event.preventDefault();
  void handleBeforeQuit().catch((error) => {
    // info 编排异常时兜底退出，避免事件被 preventDefault 后永久阻塞
    log.error(
      `[shutdown] 退出编排异常: ${error instanceof Error ? error.message : String(error)}`,
    );
    app.removeAllListeners('before-quit');
    app.quit();
  });
});

app.on('window-all-closed', () => {
  // Respect the OSX convention of having the application in memory even
  // after all windows have been closed
  if ((process as unknown as NodeJS.Process).platform !== 'darwin') {
    void (async () => {
      // info IDE 菜单"退出"仅关闭 IDE 体系窗口：平台主窗口已销毁而最后一批窗口为 IDE 窗口时，
      // 保持应用驻留（托盘常在）而非连带退出整个 Yuna；消费后立即清除避免影响后续自然退出
      const { isYunaQuitInProgress, clearYunaQuitInProgress } =
        await mainLazyModules.yunaQuitState.load();
      if (isYunaQuitInProgress()) {
        clearYunaQuitInProgress();
        // info IDE 专属调试会话无平台托盘，豁免驻留以维持 pnpm start:debug:ide 自动化自然结束
        if (!isIdeOnlyDebugMode()) {
          return;
        }
      }
      const [{ destroyTray }, { VideoInfoCacheModel }] = await Promise.all([
        mainLazyModules.tray.load(),
        mainLazyModules.videoInfoCache.load(),
      ]);
      /** 清理托盘与缓存后退出（失败也要退出，避免无界面驻留） */
      const quitNow = async (): Promise<void> => {
        await destroyTray();
        VideoInfoCacheModel.clearAllTimeoutData();
        app.quit();
      };
      await quitNow();
    })().catch((error) => {
      // info 清理失败也必须退出，避免应用无界面驻留
      log.error('[shutdown] 窗口全部关闭清理出错:', error);
      app.quit();
    });
  }
});

app
  .whenReady()
  .then(async () => {
    // info TD1: 崩溃恢复已统一在 createWindow() 中的 F17+A10+TD1 块处理
    // info 位置：await KnexDatabase.connect() + openServe() 之后，DB 已就绪时序安全
    // info 此处不再重复调用，避免双重 reconcile 与潜在竞态
    // info Q2: 移除注释掉的 createWindow() 死代码（实际在 app.on('ready') 中调用）

    app.on('activate', () => {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      if (mainWindow === null) createWindow();
    });

    // 显示器变化事件防抖处理
    let displayChangeTimeout: NodeJS.Timeout | null = null;
    const handleDisplayChange = (eventType: string) => {
      console.log(`检测到${eventType}`);

      // 清除之前的定时器
      if (displayChangeTimeout) {
        clearTimeout(displayChangeTimeout);
      }

      // 设置新的定时器，延迟500ms执行，避免频繁触发
      displayChangeTimeout = setTimeout(() => {
        void mainLazyModules.desktopWindow
          .load()
          .then(({ autoAdjustWindow }) => autoAdjustWindow())
          .catch((error) => log.warn('[Wallpaper] 窗口适配跳过:', error));
        displayChangeTimeout = null;
      }, 500);
    };

    // 监听显示器变化事件
    screen.on('display-added', () => handleDisplayChange('新显示器添加'));
    screen.on('display-removed', () => handleDisplayChange('显示器移除'));
    screen.on('display-metrics-changed', () =>
      handleDisplayChange('显示器配置变化'),
    );
  })
  .catch(console.log);

// 监听 macOS 外部协议唤起
app.on('open-url', (event, url) => {
  event.preventDefault();
  enqueueDownloadIngressArgv([url]);
});

// 监听 macOS 文件打开事件，仅接收用户明确打开的种子文件
app.on('open-file', (event, filePath) => {
  if (!isTorrentFilePath(filePath)) {
    return;
  }
  event.preventDefault();
  downloadIngressQueue.pushTorrentFile(filePath);
});

// 在主进程中监听文件打开事件
app.on('second-instance', async (_, argv) => {
  log.info('[second-instance] 检测到第二个实例启动，聚焦到现有窗口');

  // 请求第二个实例聚焦
  const focusRequest = requestSecondInstanceFocus(
    mainWindowFocusState,
    Boolean(mainWindow && !mainWindow.isDestroyed()),
  );

  if (focusRequest === 'focus-now') {
    // 立即聚焦窗口
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    }
  } else {
    log.debug('[second-instance] 主窗口尚未就绪，延迟聚焦直到 ready-to-show');
  }

  // info 下载协议与种子文件统一入队，渲染层就绪后按序消费
  enqueueDownloadIngressArgv(argv);
  await handleQuickStartArgv(argv, mainWindow);
  // info 处理 second-instance 中可能的 MCP 协议安装链接
  await handleMcpArgv(argv, mainWindow);
  // info 文件关联 second-instance：.yuna-workspace 文件双击时已有实例锁定，
  // info argv 携带文件路径，转发到 IDE 窗口挂载并跳过主窗口的通用文件分发
  const { openIdeWinForWorkspaceFileArgv } =
    await mainLazyModules.ideWin.load();
  if (openIdeWinForWorkspaceFileArgv(argv)) {
    return;
  }
  // 如果有文件路径，则发送到主窗口
  if (argv.length > 1 && mainWindow) {
    const fileFilter = argv.filter(
      (item) =>
        isAbsolute(item) &&
        item.indexOf('Yuna') === -1 &&
        !isTorrentFilePath(item),
    );
    if (fileFilter.length > 0) {
      const { systemArgvHandout } = await mainLazyModules.fileType.load();
      const systemFileType = await systemArgvHandout(
        fileFilter[fileFilter.length - 1],
        argv,
      );

      if (systemFileType) {
        if (systemFileType && systemFileType.path.indexOf('.ncm') !== -1) {
          const { ncmDecode } = await mainLazyModules.ncmDecodeModule.load();
          ncmDecode(systemFileType.path);
        } else {
          if (!mainWindow?.isVisible()) {
            mainWindow.show();
          }

          mainWindow.webContents.send(IpcMainKey.FileOpened, [
            systemFileType,
            argv,
          ]);
        }
      }
    }
  }
});

// info WebView 监听器初始化已移至 app.on('ready') 中，确保 session.defaultSession 可用

let lockScreenWallpaper = false;
// info 串行化锁屏/解锁壁纸操作，避免异步加载期间事件交错
let wallpaperPowerActionChain: Promise<void> = Promise.resolve();

// info 追加锁屏/解锁壁纸操作到串行队列
const enqueueWallpaperPowerAction = (action: () => Promise<void>): void => {
  wallpaperPowerActionChain = wallpaperPowerActionChain
    .then(action, action)
    .catch((error) => log.warn('[Wallpaper] 电源事件处理跳过:', error));
};

// info 监听系统会话锁定 (Win + L)
powerMonitor.on('lock-screen', () => {
  // info 立即取消可能进行中的错峰恢复，避免锁屏后窗口继续恢复显示
  void mainLazyModules.desktopWindow
    .load()
    .then(({ cancelWallpaperResume }) => {
      cancelWallpaperResume();
    })
    .catch((error) => log.warn('[Wallpaper] 取消恢复跳过:', error));
  enqueueWallpaperPowerAction(async () => {
    // info 检查是否默认开启桌面窗口
    const { ElectronControlModel } =
      await mainLazyModules.electronControl.load();
    const isOpenVideoWallPaper = ElectronControlModel.query(
      ElectronControlKey.IsOpenVideoWallPaper,
    );
    if (!isOpenVideoWallPaper) {
      return;
    }
    // info 系统锁屏时默认关闭
    lockScreenWallpaper = true;
    // info 优先使用暂停，保持窗口状态
    const startedAt = Date.now();
    const { pauseWallpaper, closeWallpaper } =
      await mainLazyModules.desktopWindow.load();
    if (!pauseWallpaper()) {
      closeWallpaper();
    }
    log.info(`[Wallpaper] 锁屏：壁纸已暂停 (${Date.now() - startedAt}ms)`);
  });
});

// info 监听系统会话解锁
powerMonitor.on('unlock-screen', () => {
  enqueueWallpaperPowerAction(async () => {
    if (!lockScreenWallpaper) {
      return;
    }
    lockScreenWallpaper = false;
    // info 优先使用恢复（多显示器错峰恢复）
    const startedAt = Date.now();
    const { resumeWallpaper, openDesktopWindow } =
      await mainLazyModules.desktopWindow.load();
    const resumed = await resumeWallpaper();
    if (!resumed) {
      await openDesktopWindow();
    }
    log.info(`[Wallpaper] 解锁：壁纸已恢复 (${Date.now() - startedAt}ms)`);
  });
});

// info Explorer 崩溃监控
let explorerCrashCheckInterval: NodeJS.Timeout | null = null;

// info 启动 Explorer 崩溃监控
const startExplorerCrashMonitor = () => {
  if (explorerCrashCheckInterval) return;

  explorerCrashCheckInterval = setInterval(() => {
    void (async () => {
      const { ElectronControlModel } =
        await mainLazyModules.electronControl.load();
      const isOpenVideoWallPaper = ElectronControlModel.query(
        ElectronControlKey.IsOpenVideoWallPaper,
      );
      if (!isOpenVideoWallPaper || lockScreenWallpaper) return;

      const { checkExplorerCrash, forceRecovery } =
        await mainLazyModules.desktopWindow.load();
      if (checkExplorerCrash()) {
        log.info('[Wallpaper] 检测到 Explorer 崩溃，正在恢复壁纸...');
        forceRecovery();
      }
    })().catch((error) => log.warn('[Wallpaper] Explorer 监控跳过:', error));
  }, 3000); // 3秒检查一次

  log.info('[Wallpaper] Explorer 崩溃监控已启动');
};

// info 停止 Explorer 崩溃监控
const stopExplorerCrashMonitor = () => {
  if (explorerCrashCheckInterval) {
    clearInterval(explorerCrashCheckInterval);
    explorerCrashCheckInterval = null;
    log.info('[Wallpaper] Explorer 崩溃监控已停止');
  }
};
