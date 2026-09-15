// info edgeWebViewHost：主进程原生 WebContentsView 宿主（对齐 VS Code browserView.ts 方案）
// info 定位：主进程直接 new WebContentsView({ webPreferences }) + loadURL 创建 guest 视图，
// info 渲染层不再创建 <webview>，仅保留 bounds 占位 div 上报几何信息。
// info 好处（相对 <webview> 标签）：主进程直接持有视图（无焦点路由 hack）、原生 Input 域（可删键盘
// info 翻译层）、capturePage 后台截图、findInPage 等新 API、webviewTag 弃用方向的官方替代。

import * as fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  Menu,
  WebContentsView,
} from 'electron';
import { aiLogger } from '../../../../logger';
import {
  getEdgePreloadPath,
  getEdgeSessionCertificateError,
  setEdgeSessionPermissionHook,
} from '../edgePlaywright/edgePlaywrightWire';
import type { EdgePermissionRequestHook } from '../edgePlaywright/edgeSession';

// info guest 视图专用持久 session 分区（对齐 VS Code persist:vscode-browser）：
// info 与宿主应用窗口的默认 session 隔离，浏览网站的 cookie/storage/缓存不污染主应用登录态
const EDGE_GUEST_PARTITION = 'persist:edge-browser';

// info 解析 URL 的 host（解析失败返回空串；容忍 about:/blob:/空串不抛错）
function tryParseHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return '';
  }
}

// info 判定是否为宿主级按键：带修饰键，或功能键（key 长度 >1 如 F5/Esc/Tab）
function isHostKey(input: {
  control: boolean;
  alt: boolean;
  meta: boolean;
  key: string;
}): boolean {
  if (input.control || input.alt || input.meta) {
    return true;
  }
  return input.key.length > 1;
}

// info 页面加载/进程崩溃的lastError快照（随 loading 事件与导航事件携带，驱动渲染层错误页）
interface ViewLastError {
  url: string;
  errorCode: number;
  errorDescription: string;
  // info 证书类错误详情（-200~-220 时附 issuer/fingerprint/信任态，对齐 VS Code）
  certificateError?: unknown;
}

// info guest 键盘命令 payload（preload/before-input-event 双通道转发，回放进宿主快捷键系统）
interface KeyCommandPayload {
  [key: string]: unknown;
  key: string;
  code: string;
  keyCode: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

// info 单个宿主条目：WebContentsView + 当前挂载窗口 + 生命周期状态
interface WebViewHostEntry {
  readonly view: WebContentsView;
  // info 当前挂载的窗口（跨窗口移动时 removeChildView + addChildView）
  currentWindow: BrowserWindow | undefined;
  // info 期望可见态（visible 请求在 layout 前暂存，避免视图闪现在 (0,0)）
  wantsVisible: boolean;
  // info 是否已完成首次 layout（bounds 同步）
  hasBeenLaidOut: boolean;
  // info guest 事件监听器集合（destroy 清理时逐个 removeListener，防止重复投递）
  readonly guestListeners: Array<() => void>;
  // info 最近一次加载/崩溃错误（did-start-loading 清空，随 loading 事件携带，对齐 VS Code _lastError）
  lastError: ViewLastError | undefined;
  // info 最近一次用户输入手势时间戳（弹窗门控：new-window 需 1s 内手势，对齐 VS Code）
  lastUserGestureAt: number;
  // info console 缓冲（对齐 VS Code _consoleLogs：字符串数组，上限 1000，did-navigate 清空）
  readonly consoleLogs: string[];
  // info 切 tab 占位截图缓存（隐藏前 capturePage 留档，渲染层铺底防白屏，对齐 VS Code _lastScreenshot）
  lastScreenshot: string | undefined;
  // info 消费挂起的 file:// 自动刷新（恢复可见时补刷一次；file watcher 块安装）
  consumePendingFileReload?: () => void;
  // info 关闭 file watcher（视图销毁/导航切换清理；file watcher 块安装）
  closeFileWatcher?: () => void;
  // info 用户主动导航待消费标记（loadURL/goBack/goForward 置位，did-navigate 消费，对齐 VS Code explicit）
  explicitNavigationPending: boolean;
}

// info console 缓冲上限（对齐 VS Code MAX_CONSOLE_LOG_ENTRIES）
const MAX_CONSOLE_LOG_ENTRIES = 1000;

// info 浏览器缩放档位表（对齐 VS Code browserZoomFactors，17 档离散缩放）
const BROWSER_ZOOM_FACTORS = [
  0.25,
  1 / 3,
  0.5,
  2 / 3,
  0.75,
  0.8,
  0.9,
  1,
  1.1,
  1.25,
  1.5,
  1.75,
  2,
  2.5,
  3,
  4,
  5,
];
// info 默认档位下标（对齐 VS Code browserZoomDefaultIndex = 7 即 100%）
const BROWSER_ZOOM_DEFAULT_INDEX = 7;
// info 按主机持久化的缩放档位（内存层；磁盘层为 userData/edge-zoom.json，应用启动时恢复）
const zoomByHost = new Map<string, number>();
// info zoom 持久化存储路径（惰性初始化，依赖 app.getPath）
let zoomStorePath: string | undefined;
// info zoom 持久化落盘防抖 timer（批量写入合并，避免快捷键连按频繁 IO）
let zoomFlushTimer: NodeJS.Timeout | undefined;

// info 惰性获取 zoom 持久化文件路径
function getZoomStorePath(): string {
  if (!zoomStorePath) {
    zoomStorePath = path.join(app.getPath('userData'), 'edge-zoom.json');
  }
  return zoomStorePath;
}

// info 从磁盘恢复 per-host 缩放档位（幂等；文件缺失/损坏时静默跳过）
function loadZoomStore(): void {
  try {
    const raw = fs.readFileSync(getZoomStorePath(), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const [host, index] of Object.entries(
        parsed as Record<string, unknown>,
      )) {
        if (typeof index === 'number' && Number.isInteger(index)) {
          zoomByHost.set(host, index);
        }
      }
    }
  } catch {
    // info 首次运行或文件损坏：空表启动
  }
}

// info 防抖落盘 per-host 缩放档位（100ms 合并；对齐 VS Code zoom per-host 持久化语义）
function scheduleZoomFlush(): void {
  if (zoomFlushTimer) {
    clearTimeout(zoomFlushTimer);
  }
  zoomFlushTimer = setTimeout(() => {
    zoomFlushTimer = undefined;
    try {
      const payload = JSON.stringify(Object.fromEntries(zoomByHost));
      fs.writeFileSync(getZoomStorePath(), payload, 'utf8');
    } catch (error) {
      aiLogger.warn(`[EdgeWebViewHost] zoom 持久化失败: ${String(error)}`);
    }
  }, 100);
}

// info 应用启动时恢复持久化 zoom（幂等；供模块接线处调用一次）
loadZoomStore();

// info 设备候选（设备选择器推送给渲染层 QuickPick 的数据契约，对齐 VS Code IBrowserDeviceCandidate）
interface BrowserDeviceCandidate {
  deviceId: string;
  label: string;
  detail?: string;
}

// info 设备选择请求（pending 管理：callback 暂存 + 候选列表 + 设备类型，对齐 VS Code _pendingDevices）
interface PendingDeviceRequest {
  readonly deviceType: 'usb' | 'serial' | 'hid' | 'bluetooth';
  // info Electron 事件回调（用户决策后调用；取消时蓝牙传 ''、其余传 null）
  readonly resolve: (deviceId: string | null) => void;
  // info 当前候选列表（热插拔事件刷新后更新并重推 device-request）
  devices: BrowserDeviceCandidate[];
}

// info 权限请求（pending 管理：callback 暂存 + 30 秒超时=拒绝，对齐 VS Code _pendingPermissionRequests）
interface PendingPermissionRequest {
  readonly permission: string;
  readonly requestingOrigin: string;
  // info Electron 异步决策回调（allow/deny；超时按 deny 决策）
  readonly resolve: (granted: boolean) => void;
  // info 超时 timer（决策回传或视图销毁时清理）
  timer: NodeJS.Timeout | undefined;
}

// info 未决权限弹窗超时（对齐 VS Code：30 秒无决策按拒绝处理）
const PERMISSION_REQUEST_TIMEOUT_MS = 30_000;

// info tabId → 宿主条目
const hostEntries = new Map<string, WebViewHostEntry>();
// info tabId → 待决策的设备选择请求（selectDevice op 消费；视图销毁时自动取消）
const pendingDeviceRequests = new Map<string, PendingDeviceRequest>();
// info tabId → 待决策的权限请求（setPermissionDecision op 消费；新请求覆盖旧请求=旧请求拒绝）
const pendingPermissionRequests = new Map<string, PendingPermissionRequest>();
// info session → 设备选择事件已安装标志（session 级事件只装一次；蓝牙为 webContents 级随视图安装）
const deviceEventsInstalled = new WeakSet<Electron.Session>();
// info webContentsId → tabId（destroyed 清理反查）
const tabIdByContentsId = new Map<number, string>();
// info tabId → 最近已知 URL（视图缺失自动重建时复用；创建/导航/loadURL 时持续刷新）
const lastUrlByTabId = new Map<string, string>();
// info tabId → 最近一次渲染层上报的 bounds（视图补建/晚于首报创建时重放，
// info 渲染层容器未再变化时 ResizeObserver 不会触发，需主进程主动补 layout）
const lastBoundsByTabId = new Map<
  string,
  { x: number; y: number; width: number; height: number; visible: boolean }
>();

// info 控制通道 handler 注册标志（与 edgeIpcControlHandler 同模式幂等）
let boundsHandlerRegistered = false;

// info guest 事件 → 渲染层转发通道前缀
const GUEST_EVENT_CHANNEL = 'edge:guest-event';

// info 转发到渲染层的 guest 事件类型（对齐 webview DOM 事件名，渲染层 handler 原样复用）
type GuestEventType =
  | 'did-start-loading'
  | 'did-stop-loading'
  | 'did-finish-load'
  | 'did-fail-load'
  | 'did-navigate'
  | 'did-navigate-in-page'
  | 'page-title-updated'
  | 'page-favicon-updated'
  | 'render-process-gone'
  | 'found-in-page'
  | 'dom-ready'
  | 'new-window'
  | 'console-message'
  | 'key-command'
  | 'devtools-state'
  | 'focus-state'
  | 'device-request'
  | 'device-list-update'
  | 'permission-request'
  | 'zoom-change';

type GuestEventPayload = {
  tabId: string;
  type: GuestEventType;
  data: Record<string, unknown>;
};

// info guest 事件 → 渲染层转发（事件名对齐 webview DOM 事件，渲染层按同一命名处理）
function emitGuestEvent(
  tabId: string,
  type: GuestEventType,
  data: Record<string, unknown>,
): void {
  const entry = hostEntries.get(tabId);
  const win = entry?.currentWindow;
  if (!win || win.isDestroyed()) {
    return;
  }
  const payload: GuestEventPayload = { tabId, type, data };
  try {
    win.webContents.send(GUEST_EVENT_CHANNEL, payload);
  } catch {
    // info 窗口正在销毁时的投递失败可忽略
  }
}

// info 创建主进程原生视图（对齐 VS Code：new WebContentsView → setBounds → setBackgroundColor
// info → setVisible(false) → addChildView → loadURL；可见性由首次 bounds 上报驱动）
export function createEdgeView(
  tabId: string,
  url: string,
  hostWindow: BrowserWindow,
): { webContentsId: number } {
  const existing = hostEntries.get(tabId);
  if (existing) {
    return { webContentsId: existing.view.webContents.id };
  }

  // info preload 路径未就绪时抛错（调用方 catch 后返回失败，渲染层可重试）
  const preloadPath = getEdgePreloadPath();

  // info webPreferences 对齐 VS Code browserView.ts：无 node 集成 + 沙箱隔离 + 子帧 preload + 导航不抢焦点；
  // info session 使用 persist:edge-browser 独立分区（cookie/storage 与主应用隔离，重启保留）
  const view = new WebContentsView({
    webPreferences: {
      preload: preloadPath,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: true,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
      focusOnNavigation: false,
      partition: EDGE_GUEST_PARTITION,
    },
  });

  // info 初始 bounds 屏内默认值（VS Code：1024x768，部分 OS 在屏外不开始渲染）
  view.setBounds({ x: 0, y: 0, width: 1024, height: 768 });
  view.setBackgroundColor('#FFFFFF');
  // info 初始隐藏：等首次 bounds 上报后再显示，避免闪现在 (0,0)
  view.setVisible(false);

  const entry: WebViewHostEntry = {
    view,
    currentWindow: undefined,
    wantsVisible: false,
    hasBeenLaidOut: false,
    guestListeners: [],
    lastError: undefined,
    lastUserGestureAt: -Infinity,
    consoleLogs: [],
    lastScreenshot: undefined,
    explicitNavigationPending: false,
  };
  hostEntries.set(tabId, entry);

  const wc = view.webContents;
  tabIdByContentsId.set(wc.id, tabId);

  // info guest 分区 session 安全接线：证书信任/权限/file 信任根 handler 安装（同 session 幂等复用）
  // info partition 隔离后 guest session 独立于主应用 session，必须显式安装安全配置
  // info 权限请求委托 hook：未决权限转发渲染层 PermissionDialog（对齐 VS Code onDidRequestPermission）
  void import('../edgePlaywright/edgePlaywrightWire').then(
    ({ ensureEdgeSessionConfigured }) => {
      ensureEdgeSessionConfigured(wc.session);
      ensurePermissionHookInstalled(wc.session);
    },
  );

  // info guest 事件转发（VS Code 式纯推送，35 组二分实验收敛 + VS Code 架构对齐）：
  // info 崩溃机理（Electron 41/42 Windows，v8_inspector 路径）：guest 事件回调链内「执行过任一
  // info JS handler」之后，主进程后续在独立 timer 中向其他 webContents send 会触发确定性
  // info native crash（0xC0000005）；单独的 handler 执行或单独的 timer send 均安全。
  // info VS Code（Electron 42.9.3）同场景不崩的架构原因：纯推送式——事件回调内直接组装
  // info payload 并 fire，全链路无独立 timer send（对齐 browserView.ts setupEventListeners）。
  // info 本实现采用同一形态：全部 guest 事件在回调内直接 emitGuestEvent 推送，无 flushTimer。
  // info 例外：favicon 为异步查询（executeJavaScript），在 Promise 回调（非 guest 事件回调链）
  // info 中投递；失败加载的 URL 不同步（防渲染层地址栏回写死循环，对齐渲染层 did-fail-load 语义）。

  // info 导航事件：回调内直接推送（payload 由事件参数 + webContents 同步属性组装，对齐 VS Code）
  {
    // info 查询 URL 的证书错误详情（自签名等；guest 分区 session 的证书信任表）
    const getCertError = (rawUrl: string): unknown => {
      try {
        return getEdgeSessionCertificateError(wc.session, rawUrl);
      } catch {
        return undefined;
      }
    };
    // info 组装并发送导航事件（url/title/canGoBack/canGoForward/certificateError 一次带全）
    // info explicit：地址栏/书签等用户主动导航（loadURL op 置位，对齐 VS Code explicit 标记）
    const fireNavigation = (navUrl: string): void => {
      const explicit = entry.explicitNavigationPending;
      entry.explicitNavigationPending = false;
      emitGuestEvent(tabId, 'did-navigate', {
        url: navUrl,
        title: wc.getTitle(),
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        certificateError: getCertError(navUrl),
        lastError: entry.lastError,
        explicit,
      });
    };
    const onNavigate = (_e: unknown, navUrl: string): void => {
      // info 记录最近已知 URL（视图缺失自动重建时复用）
      lastUrlByTabId.set(tabId, navUrl);
      // info 导航后重启用捏合缩放（Chromium 导航会重置视觉缩放限制，对齐 VS Code）
      wc.setVisualZoomLevelLimits(1, 3).catch(() => {});
      // info 主帧导航清空 console 缓冲（per-page 语义，对齐 VS Code did-navigate 清 _consoleLogs）
      entry.consoleLogs.length = 0;
      // info 重放按主机持久化的缩放档位（Chromium 导航重置 zoomFactor，对齐 VS Code）
      try {
        const host = new URL(navUrl).host;
        const zoomIndex = zoomByHost.get(host);
        if (zoomIndex !== undefined) {
          const factor = BROWSER_ZOOM_FACTORS[zoomIndex];
          if (factor !== undefined && factor !== 1) {
            wc.setZoomFactor(factor);
          }
          // info 同步渲染层缩放指示（重放后档位可能与显示不一致）
          emitGuestEvent(tabId, 'zoom-change', { zoomIndex });
        }
      } catch {
        // info URL 解析失败时跳过缩放重放
      }
      fireNavigation(navUrl);
    };
    wc.on('did-navigate', onNavigate);
    entry.guestListeners.push(() =>
      wc.removeListener('did-navigate', onNavigate),
    );

    // info 页内导航（SPA pushState/hash 跳转）：仅同步 URL，导航态与主帧导航一致
    const onNavigateInPage = (
      _e: unknown,
      navUrl: string,
      isMainFrame: boolean,
    ): void => {
      if (isMainFrame) {
        // info 页内主帧导航同样刷新最近已知 URL（SPA pushState/hash 跳转）
        lastUrlByTabId.set(tabId, navUrl);
        fireNavigation(navUrl);
      }
    };
    wc.on('did-navigate-in-page', onNavigateInPage);
    entry.guestListeners.push(() =>
      wc.removeListener('did-navigate-in-page', onNavigateInPage),
    );

    // info 加载失败：-3（ERR_ABORTED，用户点停止）仅结束 loading 不算错误；其余记录 lastError 并附带详情。
    // info 证书类错误（-200~-220，对齐 VS Code）附查询 guest session 证书错误详情驱动信任提示 UI
    const onFailLoad = (
      _e: unknown,
      errorCode: number,
      errorDescription: string,
      validatedURL: string,
      isMainFrame: boolean,
    ): void => {
      if (!isMainFrame) {
        return;
      }
      if (errorCode === -3) {
        entry.lastError = undefined;
        emitGuestEvent(tabId, 'did-stop-loading', {});
        return;
      }
      // info 证书类错误补充证书详情（issuer/fingerprint/已信任态，对齐 VS Code certificateError 语义）
      const isCertError = errorCode <= -200 && errorCode >= -220;
      const certificateError = isCertError
        ? getCertError(validatedURL)
        : undefined;
      // info 记录错误快照（随本次失败事件与后续导航事件携带，驱动渲染层错误页）
      entry.lastError = {
        url: validatedURL,
        errorCode,
        errorDescription,
        certificateError,
      };
      emitGuestEvent(tabId, 'did-fail-load', {
        errorCode,
        errorDescription,
        url: validatedURL,
        certificateError,
      });
    };
    wc.on('did-fail-load', onFailLoad);
    entry.guestListeners.push(() =>
      wc.removeListener('did-fail-load', onFailLoad),
    );
  }

  // info file:// 自动刷新（对齐 VS Code browserAutoReloadFeatures）：
  // info 当前页为本地文件时 watch 该文件，变更后防抖 300ms reload；不可见时挂起（记录待刷标记，
  // info 恢复可见时补刷一次）；离开 file:// 时关闭 watch
  {
    // info 当前 watcher 与防抖 timer（导航切换时重建/清理）
    let fileWatcher: fs.FSWatcher | undefined;
    let reloadTimer: NodeJS.Timeout | undefined;
    // info 不可见期间的变更挂起标记（恢复可见时补刷一次，对齐 VS Code _hasPendingChange）
    let pendingReload = false;
    // info 关闭当前 watch（幂等）
    const closeFileWatcher = (): void => {
      if (fileWatcher) {
        fileWatcher.close();
        fileWatcher = undefined;
      }
      if (reloadTimer) {
        clearTimeout(reloadTimer);
        reloadTimer = undefined;
      }
      pendingReload = false;
    };
    // info 执行刷新（防抖终点：视图存活且非加载中才刷）
    const doReload = (): void => {
      if (!wc.isDestroyed() && !wc.isLoading()) {
        wc.reload();
      }
    };
    // info file URL → 本地路径（file:///D:/x/y.html → D:\x\y.html；解析失败返回 undefined）
    const fileUrlToPath = (rawUrl: string): string | undefined => {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'file:') {
          return undefined;
        }
        return fileURLToPath(parsed);
      } catch {
        return undefined;
      }
    };
    // info 主帧导航后重建 watcher：仅 file:// 页面 watch；变更防抖 reload
    const onNavForWatch = (_e: unknown, navUrl: string): void => {
      closeFileWatcher();
      const filePath = fileUrlToPath(navUrl);
      if (!filePath) {
        return;
      }
      try {
        fileWatcher = fs.watch(filePath, () => {
          // info 不可见时挂起（VS Code 语义：不可见不刷，恢复可见时补刷）
          if (!entry.wantsVisible) {
            pendingReload = true;
            return;
          }
          if (reloadTimer) {
            clearTimeout(reloadTimer);
          }
          reloadTimer = setTimeout(() => {
            reloadTimer = undefined;
            doReload();
          }, 300);
        });
      } catch (error) {
        aiLogger.warn(`[EdgeAutoReload] watch 失败: ${String(error)}`);
      }
    };
    wc.on('did-navigate', onNavForWatch);
    entry.guestListeners.push(() => {
      wc.removeListener('did-navigate', onNavForWatch);
      closeFileWatcher();
    });
    // info 挂起变更的补刷入口（挂 entry 上供 setEdgeViewVisible 恢复可见时调用）
    entry.consumePendingFileReload = () => {
      if (pendingReload) {
        pendingReload = false;
        doReload();
      }
    };
    entry.closeFileWatcher = closeFileWatcher;
  }

  // info 页面元数据：标题/加载态/完成事件，回调内直接推送
  {
    const onTitleUpdated = (_e: unknown, title: string): void => {
      emitGuestEvent(tabId, 'page-title-updated', { title });
    };
    wc.on('page-title-updated', onTitleUpdated);
    entry.guestListeners.push(() =>
      wc.removeListener('page-title-updated', onTitleUpdated),
    );

    // info 加载开始：仅主帧导航才推 loading=true（过滤 SPA 同文档导航误闪，对齐 VS Code isLoadingMainFrame）
    const onStartLoading = (): void => {
      entry.lastError = undefined;
      if (!wc.isLoadingMainFrame()) {
        return;
      }
      emitGuestEvent(tabId, 'did-start-loading', {});
    };
    wc.on('did-start-loading', onStartLoading);
    entry.guestListeners.push(() =>
      wc.removeListener('did-start-loading', onStartLoading),
    );

    const onStopLoading = (): void => {
      emitGuestEvent(tabId, 'did-stop-loading', {});
      // info 加载完成补发 finish-load（渲染层据此记录访问历史，附带最新 url/title）
      // info 失败后的 stop-loading 也会到达（Chromium 错误页 chrome-error 也算加载完成），
      // info 此时携带 lastError 让渲染层保持错误态（否则错误页被 finish-load 清成空白）
      emitGuestEvent(tabId, 'did-finish-load', {
        url: wc.getURL(),
        title: wc.getTitle(),
        loadError: entry.lastError,
      });
    };
    wc.on('did-stop-loading', onStopLoading);
    entry.guestListeners.push(() =>
      wc.removeListener('did-stop-loading', onStopLoading),
    );
  }

  // info favicon：订阅原生 page-favicon-updated 事件（对齐 VS Code browserView.ts L281）。
  // info Chromium 在 dom-ready 时自动解析页面全部 icon（含 apple-touch-icon/动态插入），
  // info 相比 dom-ready + executeJavaScript 查询 link 标签覆盖面更全，且不在 guest 事件回调链内执行 JS。
  // info 跨 host 时上站 favicon 会残留（Chromium 不重置），订阅 will-navigate 在 host 变化时清空。
  {
    // info 当前已推送的 favicon（供 host 变化时判定是否需要清空）
    let lastFavicon = '';
    // info favicon data URL 缓存（对齐 VS Code _faviconRequestCache：同 URL 不重复 fetch）
    const faviconCache = new Map<string, string>();
    // info 抓取 favicon 并转 data URL（对齐 VS Code session.fetch force-cache；离线可用免二次请求）
    const fetchFaviconDataUrl = async (url: string): Promise<string> => {
      const cached = faviconCache.get(url);
      if (cached) {
        return cached;
      }
      try {
        const response = await wc.session.fetch(url, { cache: 'force-cache' });
        const blob = await response.arrayBuffer();
        const type = response.headers.get('content-type') ?? 'image/x-icon';
        const buffer = Buffer.from(blob);
        if (buffer.length === 0) {
          return '';
        }
        const dataUrl = `data:${type};base64,${buffer.toString('base64')}`;
        faviconCache.set(url, dataUrl);
        return dataUrl;
      } catch {
        return '';
      }
    };
    const onFaviconUpdated = (_e: unknown, favicons: string[]): void => {
      const favicon = favicons.find((item) => typeof item === 'string' && item);
      if (favicon) {
        lastFavicon = favicon;
        // info 先推原始 URL（渲染层立即显示），data URL 化成功后二次推送替换
        emitGuestEvent(tabId, 'page-favicon-updated', { favicons: [favicon] });
        void fetchFaviconDataUrl(favicon).then((dataUrl) => {
          if (dataUrl && lastFavicon === favicon) {
            emitGuestEvent(tabId, 'page-favicon-updated', {
              favicons: [dataUrl],
            });
          }
        });
      }
    };
    wc.on('page-favicon-updated', onFaviconUpdated);
    entry.guestListeners.push(() =>
      wc.removeListener('page-favicon-updated', onFaviconUpdated),
    );

    // info 跨 host 导航时清空 favicon（对齐 VS Code will-navigate host 变化清 _lastFavicon）
    const onWillNavigate = (event: { url: string }): void => {
      const nextHost = tryParseHost(event.url);
      const currHost = tryParseHost(wc.getURL());
      if (nextHost !== currHost && lastFavicon) {
        lastFavicon = '';
        emitGuestEvent(tabId, 'page-favicon-updated', { favicons: [] });
      }
    };
    wc.on('will-navigate', onWillNavigate);
    entry.guestListeners.push(() =>
      wc.removeListener('will-navigate', onWillNavigate),
    );
  }

  // info 进程与控制台事件（纯推送形态）：
  // info render-process-gone — 无替代信号源，进程死亡必须即时投递（记录 lastError 驱动渲染层崩溃页）
  {
    const listener = (
      _e: unknown,
      details: { exitCode?: number; reason?: string },
    ): void => {
      entry.lastError = {
        url: wc.getURL(),
        errorCode: details?.exitCode ?? 0,
        errorDescription: `Render process gone: ${details?.reason ?? 'unknown'}`,
      };
      emitGuestEvent(tabId, 'render-process-gone', {
        exitCode: entry.lastError.errorCode,
        reason: details?.reason ?? 'unknown',
        lastError: entry.lastError,
      });
    };
    wc.on('render-process-gone', listener);
    entry.guestListeners.push(() =>
      wc.removeListener('render-process-gone', listener),
    );
  }

  // info 焦点状态事件：guest 获得或失去焦点时同步给渲染层（驱动宿主焦点管理）
  {
    const onFocus = (): void => {
      emitGuestEvent(tabId, 'focus-state', { focused: true });
    };
    const onBlur = (): void => {
      emitGuestEvent(tabId, 'focus-state', { focused: false });
    };
    wc.on('focus', onFocus);
    wc.on('blur', onBlur);
    entry.guestListeners.push(() => {
      wc.removeListener('focus', onFocus);
      wc.removeListener('blur', onBlur);
    });
  }

  // info 输入手势跟踪：记录最近一次用户输入时间（弹窗门控依据，对齐 VS Code input-event）
  {
    const onInputEvent = (_e: unknown, details: { type?: string }): void => {
      if (
        details?.type === 'rawKeyDown' ||
        details?.type === 'keyDown' ||
        details?.type === 'mouseDown' ||
        details?.type === 'pointerDown'
      ) {
        entry.lastUserGestureAt = Date.now();
      }
    };
    wc.on('input-event', onInputEvent);
    entry.guestListeners.push(() =>
      wc.removeListener('input-event', onInputEvent),
    );
  }

  // info 键盘兜底转发通道：页面不可用（隐藏/崩溃/DevTools 暂停）时 preload 无法转发，
  // info 主进程在 before-input-event 拦截带修饰键/功能键并转发（对齐 VS Code before-input-event）
  {
    const onBeforeInput = (
      e: { preventDefault: () => void },
      input: Electron.Input,
    ): void => {
      if (input.type !== 'keyDown') {
        return;
      }
      // info 页面可见且存活时交给页面与 preload 处理，不拦截
      if (
        entry.view.getVisible() &&
        !wc.isCrashed() &&
        !isHostKey({
          control: input.control,
          alt: input.alt,
          meta: input.meta,
          key: input.key,
        })
      ) {
        return;
      }
      if (!isHostKey(input)) {
        return;
      }
      e.preventDefault();
      const payload: KeyCommandPayload = {
        key: input.key,
        code: input.code ?? '',
        keyCode: '',
        ctrlKey: input.control,
        altKey: input.alt,
        metaKey: input.meta,
        shiftKey: input.shift,
      };
      emitGuestEvent(tabId, 'key-command', payload);
    };
    wc.on('before-input-event', onBeforeInput);
    entry.guestListeners.push(() =>
      wc.removeListener('before-input-event', onBeforeInput),
    );
  }

  // info DevTools 开关状态事件：同步给渲染层（F12 后 UI 状态联动）。
  // info 同时给 DevTools webContents 装按键转发（对齐 VS Code devToolsWebContents keydown 转发：
  // info DevTools 面板聚焦时宿主快捷键仍生效）。先 off 再 on 防 DevTools 复用同一 wc 导致双注册
  {
    // info DevTools wc 上的按键转发 handler（开/关时装卸）
    let devToolsKeyHandler:
      ((_e: unknown, input: Electron.Input) => void) | undefined;
    const detachDevToolsKeyForward = (): void => {
      const devWc = wc.devToolsWebContents;
      if (devWc && devToolsKeyHandler) {
        try {
          devWc.removeListener('before-input-event', devToolsKeyHandler);
        } catch {
          // info DevTools wc 已销毁时移除失败可忽略
        }
        devToolsKeyHandler = undefined;
      }
    };
    const onDevToolsOpened = (): void => {
      emitGuestEvent(tabId, 'devtools-state', { isDevToolsOpen: true });
      // info 装载 DevTools 按键转发（先卸旧的防重复）
      detachDevToolsKeyForward();
      const devWc = wc.devToolsWebContents;
      if (!devWc) {
        return;
      }
      devToolsKeyHandler = (_e, input: Electron.Input): void => {
        if (input.type !== 'keyDown' || !isHostKey(input)) {
          return;
        }
        emitGuestEvent(tabId, 'key-command', {
          key: input.key,
          code: input.code ?? '',
          keyCode: '',
          ctrlKey: input.control,
          altKey: input.alt,
          metaKey: input.meta,
          shiftKey: input.shift,
        });
      };
      devWc.on('before-input-event', devToolsKeyHandler);
    };
    const onDevToolsClosed = (): void => {
      emitGuestEvent(tabId, 'devtools-state', { isDevToolsOpen: false });
      detachDevToolsKeyForward();
    };
    wc.on('devtools-opened', onDevToolsOpened);
    wc.on('devtools-closed', onDevToolsClosed);
    entry.guestListeners.push(() => {
      wc.removeListener('devtools-opened', onDevToolsOpened);
      wc.removeListener('devtools-closed', onDevToolsClosed);
      detachDevToolsKeyForward();
    });
  }
  // info console-message — 渲染层元素选择链路依赖即时消息，回调内直接推送。
  // info 采用 Electron 42 新签名（details 对象含 level/message/lineNumber/sourceId），
  // info 旧位置参数（level, message, line, sourceId）已 @deprecated，未来版本将移除。
  // info 对齐 VS Code「低频大体积才缓存-拉取」的分工，元素选择属低频即时场景。
  // info 同时缓冲到 entry.consoleLogs（对齐 VS Code console-message 捕获：[level] message 拼接，
  // info 上限 MAX_CONSOLE_LOG_ENTRIES，did-navigate 清空，getConsoleLogs 拉取式查询）
  {
    // info 新签名：首参为 Event<WebContentsConsoleMessageEventParams>（交叉类型，level/message 直读）
    const listener = (
      details: Electron.Event<Electron.WebContentsConsoleMessageEventParams>,
    ): void => {
      // info 缓冲追加（对齐 VS Code `${level} ${message}` 拼接格式）
      entry.consoleLogs.push(`[${details.level}] ${details.message}`);
      if (entry.consoleLogs.length > MAX_CONSOLE_LOG_ENTRIES) {
        entry.consoleLogs.splice(
          0,
          entry.consoleLogs.length - MAX_CONSOLE_LOG_ENTRIES,
        );
      }
      emitGuestEvent(tabId, 'console-message', {
        level: details.level,
        message: details.message,
        lineNumber: details.lineNumber,
        sourceId: details.sourceId,
      });
    };
    wc.on('console-message', listener);
    entry.guestListeners.push(() =>
      wc.removeListener('console-message', listener),
    );
  }

  // info will-prevent-unload：页面 beforeunload 拦截关闭时一律放行关闭（对齐 VS Code，禁原生确认框）
  const onPreventUnload = (event: { preventDefault: () => void }): void => {
    event.preventDefault();
  };
  wc.on('will-prevent-unload', onPreventUnload);
  entry.guestListeners.push(() =>
    wc.removeListener('will-prevent-unload', onPreventUnload),
  );

  // info login：隧道代理自动回填凭据（对齐 VS Code login 事件；本项目暂无代理配置源，
  // info 保留 127.0.0.1 代理端口判定框架，凭据经环境变量 EDGE_PROXY_AUTH 注入时生效）
  const onLogin = (
    event: { preventDefault: () => void },
    _details: unknown,
    authInfo: { isProxy?: boolean; host?: string },
    callback: (username?: string, password?: string) => void,
  ): void => {
    const proxyAuth = process.env.EDGE_PROXY_AUTH;
    if (authInfo.isProxy && authInfo.host === '127.0.0.1' && proxyAuth) {
      const separatorIndex = proxyAuth.indexOf(':');
      if (separatorIndex > 0) {
        event.preventDefault();
        callback(
          proxyAuth.slice(0, separatorIndex),
          proxyAuth.slice(separatorIndex + 1),
        );
      }
    }
  };
  wc.on('login', onLogin);
  entry.guestListeners.push(() => wc.removeListener('login', onLogin));

  // info 右键菜单：主进程按 ContextMenuParams 动态构建（对齐 VS Code showContextMenu）：
  // info 链接 → 新标签打开/复制链接；图片 → 新标签打开/复制地址；选区 → 复制；可编辑 → 编辑项；空 → 导航项
  const onContextMenu = (
    _e: unknown,
    params: Electron.ContextMenuParams,
  ): void => {
    showGuestContextMenu(tabId, wc, params);
  };
  wc.on('context-menu', onContextMenu);
  entry.guestListeners.push(() =>
    wc.removeListener('context-menu', onContextMenu),
  );

  // info setWindowOpenHandler 替代 webview new-window：拦截弹窗转交渲染层决策（后台开 tab）。
  // info 弹窗手势门控（对齐 VS Code）：new-window 型弹窗要求 1 秒内有用户输入手势，防恶意页面刷弹窗；
  // info background-tab/foreground-tab（链接 target=_blank 类）直接放行转交
  wc.setWindowOpenHandler(({ url: targetUrl, disposition }) => {
    if (disposition === 'new-window') {
      if (Date.now() - entry.lastUserGestureAt > 1000) {
        return { action: 'deny' };
      }
      // info 一次手势只允许一个弹窗（消费手势配额）
      entry.lastUserGestureAt = -Infinity;
    }
    emitGuestEvent(tabId, 'new-window', { url: targetUrl, disposition });
    return { action: 'deny' };
  });

  // info 页内查找结果事件：转发匹配序号/总数（渲染层查找条 UI 消费）
  const onFoundInPage = (
    _e: unknown,
    result: Electron.FoundInPageResult,
  ): void => {
    emitGuestEvent(tabId, 'found-in-page', {
      activeMatchOrdinal: result.activeMatchOrdinal,
      matches: result.matches,
    });
  };
  wc.on('found-in-page', onFoundInPage);
  entry.guestListeners.push(() =>
    wc.removeListener('found-in-page', onFoundInPage),
  );

  // info webContents 销毁（tab 关闭/渲染进程崩溃）时同步清理宿主；
  // info 未决策的设备选择请求自动取消（对齐 VS Code resolveDevice(requestId, null)）；
  // info 未决策的权限请求自动拒绝并清理超时 timer
  wc.once('destroyed', () => {
    const pending = pendingDeviceRequests.get(tabId);
    if (pending) {
      pendingDeviceRequests.delete(tabId);
      pending.resolve(pending.deviceType === 'bluetooth' ? '' : null);
    }
    const pendingPermission = pendingPermissionRequests.get(tabId);
    if (pendingPermission) {
      pendingPermissionRequests.delete(tabId);
      if (pendingPermission.timer) {
        clearTimeout(pendingPermission.timer);
      }
      pendingPermission.resolve(false);
    }
    releaseEntry(tabId);
  });

  // info 设备选择事件安装：session 级（USB/串口/HID）幂等安装一次 + 蓝牙 wc 级随视图安装。
  // info 蓝牙扫描期 Electron 会重复触发 select-bluetooth-device（beginDeviceRequest 折叠刷新）。
  // info 异步 import 规避与 35 组二分实验收敛的「guest 事件回调链内 import」风险（安装期非回调链）
  void ensureDeviceEventsInstalled(wc.session).catch((error) => {
    aiLogger.warn(`[EdgeWebViewHost] 设备选择事件安装失败: ${String(error)}`);
  });
  {
    const onBluetoothDevice = (
      _e: unknown,
      devices: Electron.BluetoothDevice[],
      callback: (deviceId: string) => void,
    ): void => {
      const candidates: BrowserDeviceCandidate[] = devices.map((device) => ({
        deviceId: device.deviceId,
        label: device.deviceName || '蓝牙设备',
      }));
      beginDeviceRequest(tabId, 'bluetooth', candidates, (deviceId) => {
        callback(deviceId ?? '');
      });
    };
    wc.on('select-bluetooth-device', onBluetoothDevice);
    entry.guestListeners.push(() =>
      wc.removeListener('select-bluetooth-device', onBluetoothDevice),
    );
  }

  // info 挂载到宿主窗口并加载目标 URL
  hostWindow.contentView.addChildView(view);
  entry.currentWindow = hostWindow;
  // info 窗口关闭兜底：宿主窗口销毁时同步销毁仍挂载其上的视图（防孤儿视图残留盖屏）
  hostWindow.once('closed', () => {
    if (hostEntries.get(tabId)?.currentWindow === hostWindow) {
      destroyEdgeView(tabId);
    }
  });
  // info 记录最近已知 URL（视图缺失自动重建时复用）
  lastUrlByTabId.set(tabId, url);
  void wc.loadURL(url);

  aiLogger.info(
    `[EdgeWebViewHost] 原生视图已创建: tabId=${tabId}, url=${url}, webContentsId=${wc.id}`,
  );
  return { webContentsId: wc.id };
}

// info 发起设备选择请求：登记 pending + 推送 device-request 到渲染层（渲染层弹 QuickPick 风格选择器）。
// info 权限门控（对齐 VS Code）：Devices 类权限未允许时直接 callback 取消，不弹 UI。
// info 蓝牙特殊：Electron 会对同一 chooser 重复触发 select-bluetooth-device，需折叠（已有 pending 直接刷新列表）
function beginDeviceRequest(
  tabId: string,
  deviceType: PendingDeviceRequest['deviceType'],
  devices: BrowserDeviceCandidate[],
  resolve: (deviceId: string | null) => void,
): void {
  const wc = hostEntries.get(tabId)?.view.webContents;
  if (!wc || wc.isDestroyed()) {
    // info 视图未挂载即请求（对齐 VS Code view 未 claim 立即 cancel）
    resolve(deviceType === 'bluetooth' ? '' : null);
    return;
  }
  const existing = pendingDeviceRequests.get(tabId);
  if (existing && existing.deviceType === deviceType) {
    // info 蓝牙重复事件折叠：仅刷新候选列表并重推
    existing.devices = devices;
    emitGuestEvent(tabId, 'device-request', {
      deviceType,
      requestId: tabId,
      devices,
    });
    return;
  }
  if (existing) {
    // info 不同类型的新请求到达：取消旧请求（Electron 单 chooser 语义）
    pendingDeviceRequests.delete(tabId);
    existing.resolve(deviceType === 'bluetooth' ? '' : null);
  }
  pendingDeviceRequests.set(tabId, { deviceType, resolve, devices });
  emitGuestEvent(tabId, 'device-request', {
    deviceType,
    requestId: tabId,
    devices,
  });
}

// info 安装 session 级设备选择事件（USB/串口/HID）+ 热插拔刷新（幂等：同 session 只装一次）。
// info 热插拔事件（usb-device-added/removed 等）刷新 pending 列表并重推 device-request（对齐 VS Code）。
// info 权限检查走 EdgeSessionConfig 的 permissionStates（Devices 类权限默认 deny，显式 allow 后弹 UI）
async function ensureDeviceEventsInstalled(
  session: Electron.Session,
): Promise<void> {
  if (deviceEventsInstalled.has(session)) {
    return;
  }
  deviceEventsInstalled.add(session);
  // info 权限配置查询（设备类权限默认 deny，用户/设置放行后才弹选择器）
  const { ensureEdgeSessionConfigured } =
    await import('../edgePlaywright/edgePlaywrightWire');
  const isDeviceAllowed = (permission: string): boolean => {
    try {
      return (
        ensureEdgeSessionConfigured(session).getPermission(permission) ===
        'allow'
      );
    } catch {
      return false;
    }
  };

  // info select-usb-device：navigator.usb.requestDevice 触发
  session.on(
    'select-usb-device',
    (event, details: Electron.SelectUsbDeviceDetails, callback) => {
      event.preventDefault();
      const candidates: BrowserDeviceCandidate[] = details.deviceList.map(
        (device) => ({
          deviceId: device.deviceId,
          label: device.productName || 'USB 设备',
          detail: device.manufacturerName,
        }),
      );
      const tabId = findTabIdBySession(session);
      if (!tabId || !isDeviceAllowed('usb')) {
        callback();
        return;
      }
      beginDeviceRequest(tabId, 'usb', candidates, (deviceId) => {
        callback(deviceId ?? undefined);
      });
    },
  );

  // info select-serial-port：navigator.serial.requestPort 触发（callback 必须收 string，'' 取消）
  session.on(
    'select-serial-port',
    (
      event,
      portList: Electron.SerialPort[],
      webContents: Electron.WebContents,
      callback,
    ) => {
      event.preventDefault();
      const tabId = tabIdByContentsId.get(webContents.id);
      if (!tabId || !isDeviceAllowed('serial')) {
        callback('');
        return;
      }
      const candidates: BrowserDeviceCandidate[] = portList.map((port) => ({
        deviceId: port.portId,
        label: port.displayName || port.portName,
        detail: port.vendorId
          ? `VID ${port.vendorId} PID ${port.productId ?? '-'}`
          : undefined,
      }));
      beginDeviceRequest(tabId, 'serial', candidates, (deviceId) => {
        callback(deviceId ?? '');
      });
    },
  );

  // info select-hid-device：navigator.hid.requestDevice 触发
  session.on(
    'select-hid-device',
    (event, details: Electron.SelectHidDeviceDetails, callback) => {
      event.preventDefault();
      const candidates: BrowserDeviceCandidate[] = details.deviceList.map(
        (device) => ({
          deviceId: device.deviceId,
          label: device.name || 'HID 设备',
          detail: device.serialNumber,
        }),
      );
      const wcFrame = details.frame;
      // info 发起方 frame → webContents 反查：匹配主帧 processId+routingId（processId 非 wc.id）
      let tabId: string | undefined;
      if (wcFrame) {
        for (const [candidateTabId, entry] of hostEntries) {
          const candidateWc = entry.view.webContents;
          if (
            candidateWc.mainFrame.processId === wcFrame.processId &&
            candidateWc.mainFrame.routingId === wcFrame.routingId
          ) {
            tabId = candidateTabId;
            break;
          }
        }
      }
      tabId = tabId ?? findTabIdByAnyHost();
      if (!tabId || !isDeviceAllowed('hid')) {
        callback();
        return;
      }
      beginDeviceRequest(tabId, 'hid', candidates, (deviceId) => {
        callback(deviceId ?? undefined);
      });
    },
  );

  // info 热插拔：USB 设备插拔时刷新 pending 列表（对齐 VS Code usb-device-added/removed）
  const refreshUsbPending = (device: Electron.USBDevice): void => {
    for (const [tabId, pending] of pendingDeviceRequests) {
      if (pending.deviceType !== 'usb') {
        continue;
      }
      const list = new Map(pending.devices.map((d) => [d.deviceId, d]));
      if (!list.has(device.deviceId)) {
        list.set(device.deviceId, {
          deviceId: device.deviceId,
          label: device.productName || 'USB 设备',
          detail: device.manufacturerName,
        });
      } else if (device.productName) {
        list.set(device.deviceId, {
          ...list.get(device.deviceId)!,
          label: device.productName,
        });
      }
      pending.devices = [...list.values()];
      emitGuestEvent(tabId, 'device-list-update', {
        deviceType: 'usb',
        requestId: tabId,
        devices: pending.devices,
      });
    }
  };
  session.on('usb-device-added', (_e, device: Electron.USBDevice) =>
    refreshUsbPending(device),
  );
  session.on('usb-device-removed', (_e, device: Electron.USBDevice) => {
    for (const [tabId, pending] of pendingDeviceRequests) {
      if (pending.deviceType !== 'usb') {
        continue;
      }
      pending.devices = pending.devices.filter(
        (d) => d.deviceId !== device.deviceId,
      );
      emitGuestEvent(tabId, 'device-list-update', {
        deviceType: 'usb',
        requestId: tabId,
        devices: pending.devices,
      });
    }
  });
}

// info 标记用户主动导航待消费（view-op goBack/goForward/loadURL 调用；did-navigate 时消费）
function markExplicitNavigation(tabId: string): void {
  const entry = hostEntries.get(tabId);
  if (entry) {
    entry.explicitNavigationPending = true;
  }
}

// info 反查 device 请求所属 tab：USB 事件 frame 无直接 webContents 引用时按 session 匹配。
// info 单 guest 分区下同一 session 可能挂多个视图，优先取首个（当前单窗口近似语义）
function findTabIdBySession(session: Electron.Session): string | undefined {
  for (const [tabId, entry] of hostEntries) {
    if (entry.view.webContents.session === session) {
      return tabId;
    }
  }
  return undefined;
}

// info HID 反查兜底：frame.processId 是进程 ID 非 webContents.id，无法直接映射时取首个 host
function findTabIdByAnyHost(): string | undefined {
  return hostEntries.keys().next().value;
}

// info 安装 session 级权限请求委托 hook（幂等：同 session 只装一次）。
// info 未决权限（geolocation/notifications/camera 等非白名单类）转发渲染层 PermissionDialog，
// info 30 秒无决策按拒绝（对齐 VS Code _pendingPermissionRequests 超时语义）
const permissionHookInstalled = new WeakSet<Electron.Session>();
function ensurePermissionHookInstalled(session: Electron.Session): void {
  if (permissionHookInstalled.has(session)) {
    return;
  }
  permissionHookInstalled.add(session);
  // info 委托 hook：组装 pending + 推送 permission-request 事件；决策回传 op 消费
  const hook: EdgePermissionRequestHook = (
    permission,
    requestingOrigin,
    callback,
  ) => {
    const tabId = findTabIdBySession(session);
    if (!tabId) {
      callback(false);
      return;
    }
    // info 新请求覆盖旧请求：旧请求立即按拒绝决策（对齐 VS Code 单 pending 语义）
    const existing = pendingPermissionRequests.get(tabId);
    if (existing) {
      if (existing.timer) {
        clearTimeout(existing.timer);
      }
      existing.resolve(false);
    }
    // info 超时兜底：30 秒无决策按拒绝
    const pending: PendingPermissionRequest = {
      permission,
      requestingOrigin,
      resolve: callback,
      timer: undefined,
    };
    pending.timer = setTimeout(() => {
      if (pendingPermissionRequests.get(tabId) === pending) {
        pendingPermissionRequests.delete(tabId);
        callback(false);
        // info 超时通知渲染层关闭弹窗（对齐 VS Code 导航/销毁/超时 settle 语义）
        emitGuestEvent(tabId, 'permission-request', {
          permission: '',
          requestingOrigin: '',
        });
      }
    }, PERMISSION_REQUEST_TIMEOUT_MS);
    pendingPermissionRequests.set(tabId, pending);
    emitGuestEvent(tabId, 'permission-request', {
      permission,
      requestingOrigin,
    });
  };
  setEdgeSessionPermissionHook(session, hook);
}

// info 构建 guest 右键菜单：对齐 VS Code showContextMenu 完整结构：
// info 链接 → 后台新 tab / 外部浏览器 / 复制链接（text+html）；图片 → 新 tab / 复制图片 / 复制地址；
// info 可编辑 → 剪切/复制/粘贴/粘贴并匹配样式/全选（editFlags 绑定可用性）；只读选区 → 复制；
// info 空白区域 → 后退/前进/刷新兜底；Inspect 恒显（inspectElement）
// info 菜单点击的「新标签打开」复用渲染层 new-window 事件流（emitGuestEvent 转渲染层建 tab）
function showGuestContextMenu(
  tabId: string,
  wc: Electron.WebContents,
  params: Electron.ContextMenuParams,
): void {
  const menuItems: Electron.MenuItemConstructorOptions[] = [];

  // info 链接菜单：后台新标签打开（走渲染层 onNewTabRequest）+ 外部浏览器 + 复制链接
  if (params.linkURL) {
    menuItems.push(
      {
        label: '在新标签页中打开链接',
        click: () => {
          emitGuestEvent(tabId, 'new-window', {
            url: params.linkURL,
            disposition: 'background-tab',
          });
        },
      },
      {
        label: '在系统默认浏览器中打开',
        click: () => {
          void import('electron').then(({ shell }) =>
            shell.openExternal(params.linkURL),
          );
        },
      },
      {
        label: '复制链接地址',
        click: () => {
          // info 对齐 VS Code Copy Link：剪贴板同时写 text 与 html（粘贴富文本可点击）
          clipboard.write({
            text: params.linkURL,
            html: `<a href="${params.linkURL}">${params.linkText || params.linkURL}</a>`,
          });
        },
      },
      { type: 'separator' },
    );
  }

  // info 图片菜单：新标签打开 + 复制图片（copyImageAt）+ 复制图片地址
  if (params.mediaType === 'image' && params.srcURL) {
    menuItems.push(
      {
        label: '在新标签页中打开图片',
        click: () => {
          emitGuestEvent(tabId, 'new-window', {
            url: params.srcURL.toString(),
            disposition: 'background-tab',
          });
        },
      },
      {
        label: '复制图片',
        click: () => {
          // info 按右键坐标抓取图像位图写入剪贴板（对齐 VS Code Copy Image）
          wc.copyImageAt(params.x, params.y);
        },
      },
      {
        label: '复制图片地址',
        click: () => {
          clipboard.writeText(params.srcURL.toString());
        },
      },
      { type: 'separator' },
    );
  }

  // info 可编辑元素：剪切/复制/粘贴/粘贴并匹配样式/全选（role 菜单，editFlags 绑定可用性，对齐 VS Code）
  // info 只读选区：仅复制（对齐 VS Code 非 editable + selectionText 分支）
  if (params.isEditable || params.selectionText) {
    const { editFlags } = params;
    if (params.selectionText && !params.isEditable) {
      menuItems.push(
        {
          label: '复制',
          click: () => {
            wc.copy();
          },
        },
        { type: 'separator' },
      );
    } else {
      menuItems.push(
        {
          label: '剪切',
          enabled: editFlags.canCut,
          click: () => {
            wc.cut();
          },
        },
        {
          label: '复制',
          enabled: editFlags.canCopy,
          click: () => {
            wc.copy();
          },
        },
        {
          label: '粘贴',
          enabled: editFlags.canPaste,
          click: () => {
            wc.paste();
          },
        },
        {
          label: '粘贴并匹配样式',
          enabled: editFlags.canPaste,
          click: () => {
            wc.pasteAndMatchStyle();
          },
        },
        {
          label: '全选',
          enabled: editFlags.canSelectAll,
          click: () => {
            wc.selectAll();
          },
        },
        { type: 'separator' },
      );
    }
  }

  // info 空白区域兜底导航项：仅当链接/图片/编辑项均未产生菜单时追加（对齐 VS Code
  // info menu.items.length === 0 分支：Back/Forward/Reload 附快捷键标签）
  if (menuItems.length === 0) {
    menuItems.push(
      {
        label: '后退',
        enabled: wc.navigationHistory.canGoBack(),
        accelerator: 'Alt+Left',
        click: () => {
          wc.goBack();
        },
      },
      {
        label: '前进',
        enabled: wc.navigationHistory.canGoForward(),
        accelerator: 'Alt+Right',
        click: () => {
          wc.goForward();
        },
      },
      {
        label: '刷新',
        accelerator: 'Ctrl+R',
        click: () => {
          wc.reload();
        },
      },
      { type: 'separator' },
    );
  }

  // info Inspect 恒显：按右键坐标打开 DevTools 元素检查（对齐 VS Code Inspect Element）
  menuItems.push({
    label: '检查',
    click: () => {
      if (!wc.isDevToolsOpened()) {
        wc.openDevTools();
      }
      wc.inspectElement(params.x, params.y);
    },
  });

  // info popup 定位到 guest 内右键坐标（对齐 VS Code：viewBounds 偏移 + sourceType 透传）
  const entryForPopup = hostEntries.get(tabId);
  const popupWindow = entryForPopup?.currentWindow;
  Menu.buildFromTemplate(menuItems).popup(
    popupWindow && !popupWindow.isDestroyed()
      ? {
          window: popupWindow,
          x: entryForPopup.view.getBounds().x + params.x,
          y: entryForPopup.view.getBounds().y + params.y,
          sourceType: params.menuSourceType,
        }
      : undefined,
  );
}

// info 销毁指定 tab 的原生视图（closeTab 主动路径；destroyed 事件兜底路径共用 releaseEntry）。
// info 顺序对齐 VS Code browserView.dispose：先摘除窗口挂载再 close webContents，
// info Windows 上「先销毁后摘除」会触发 native crash（electronjs#44934 同模式）
export function destroyEdgeView(tabId: string): void {
  const entry = hostEntries.get(tabId);
  if (!entry) {
    return;
  }
  const wc = entry.view.webContents;
  if (wc.isDestroyed()) {
    releaseEntry(tabId);
    return;
  }
  // info 先同步摘除窗口挂载（避免销毁过程中视图仍参与合成），再关闭 webContents
  try {
    if (entry.currentWindow && !entry.currentWindow.isDestroyed()) {
      entry.currentWindow.contentView.removeChildView(entry.view);
      entry.currentWindow = undefined;
    }
  } catch {
    // info 窗口正在销毁时摘除失败可忽略
  }
  wc.once('destroyed', () => releaseEntry(tabId));
  wc.close();
}

// info 释放宿主条目：摘除窗口挂载 + 清理 guest 监听 + 删除索引（不主动 close webContents）
function releaseEntry(tabId: string): void {
  const entry = hostEntries.get(tabId);
  if (!entry) {
    return;
  }
  for (const dispose of entry.guestListeners) {
    try {
      dispose();
    } catch {
      // info webContents 已销毁时 removeListener 可能抛错，忽略
    }
  }
  try {
    if (entry.currentWindow && !entry.currentWindow.isDestroyed()) {
      entry.currentWindow.contentView.removeChildView(entry.view);
    }
  } catch {
    /* 视图可能已随 webContents 销毁 */
  }
  hostEntries.delete(tabId);
  // info webContents 销毁后 view.webContents 变 undefined，需防御性读取（crash 修复）
  try {
    const contentsId = entry.view.webContents?.id;
    if (
      contentsId !== undefined &&
      tabIdByContentsId.get(contentsId) === tabId
    ) {
      tabIdByContentsId.delete(contentsId);
    }
  } catch {
    // info 视图已随 webContents 销毁时读 id 失败可忽略
  }
  aiLogger.info(`[EdgeWebViewHost] 释放视图: tabId=${tabId}`);
}

// info 查询指定 tab 的 webContentsId（agent 链路/注册表接线用）
export function getEdgeViewWebContentsId(tabId: string): number | undefined {
  const entry = hostEntries.get(tabId);
  if (!entry || entry.view.webContents.isDestroyed()) {
    return undefined;
  }
  return entry.view.webContents.id;
}

// info 隐藏前抓取占位截图：await 完成后才允许隐藏（调用方配合）。
// info 关键时序：setVisible(false)/setBounds(0,0) 会立即释放合成表面，异步 capturePage 若在
// info 隐藏动作之后完成会报「Current display surface not available for capture」，
// info 因此必须等截图 resolve 再隐藏（VS Code capturePage({stayHidden:true}) 在 Electron
// info 无 stayHidden 参数下的等价实现：可见状态下完成快照）。
// info UnknownVizError 重试（对齐 VS Code：合成器尚未就绪时最多 5 次间隔 16ms）
const CAPTURE_RETRY_MAX = 5;
const CAPTURE_RETRY_DELAY_MS = 16;

// info 快照推送通道：隐藏前截图完成后主动推给宿主渲染层，
// info 事件驱动刷新铺底（替代渲染层固定延迟轮询，消除纯色窗口期）
const PLACEHOLDER_SCREENSHOT_UPDATED_CHANNEL =
  'edge:placeholder-screenshot-updated';

async function capturePlaceholderScreenshot(tabId: string): Promise<void> {
  const entry = hostEntries.get(tabId);
  const wc = entry?.view.webContents;
  if (!entry || !wc || wc.isDestroyed()) {
    return;
  }
  const bounds = entry.view.getBounds();
  if (bounds.width <= 0 || bounds.height <= 0) {
    return;
  }
  // info 重试循环：UnknownVizError（合成器未就绪）时短暂等待后重试
  for (let attempt = 0; attempt < CAPTURE_RETRY_MAX; attempt++) {
    try {
      const image = await wc.capturePage({
        x: 0,
        y: 0,
        width: bounds.width,
        height: bounds.height,
      });
      if (image.isEmpty()) {
        return;
      }
      entry.lastScreenshot = `data:image/png;base64,${image
        .toPNG()
        .toString('base64')}`;
      // info 截图留档即推送渲染层（浮层遮挡链路依赖此事件即时铺底）
      const hostWin = entry.currentWindow;
      if (
        hostWin &&
        !hostWin.isDestroyed() &&
        !hostWin.webContents.isDestroyed()
      ) {
        hostWin.webContents.send(PLACEHOLDER_SCREENSHOT_UPDATED_CHANNEL, {
          tabId,
          dataUrl: entry.lastScreenshot,
        });
      }
      return;
    } catch (error) {
      // info 仅合成器未就绪类错误重试，其余立即放弃
      const message = error instanceof Error ? error.message : String(error);
      if (!/UnknownVizError|display surface/i.test(message)) {
        aiLogger.warn(
          `[EdgeWebViewHost] 占位截图失败: tabId=${tabId}, error=${message}`,
        );
        return;
      }
      if (attempt === CAPTURE_RETRY_MAX - 1) {
        aiLogger.warn(
          `[EdgeWebViewHost] 占位截图重试耗尽: tabId=${tabId}, error=${message}`,
        );
        return;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, CAPTURE_RETRY_DELAY_MS),
      );
    }
  }
}

// info 按 tabId 切换视图可见态（switchTab 主进程路径；渲染层 bounds 通道仍可收窄几何）。
// info async：隐藏前需等待占位截图完成（合成表面在 setVisible(false) 后不可用）
export async function setEdgeViewVisible(
  tabId: string,
  visible: boolean,
): Promise<void> {
  const entry = hostEntries.get(tabId);
  if (!entry || entry.view.webContents.isDestroyed()) {
    return;
  }
  entry.wantsVisible = visible;
  if (!entry.hasBeenLaidOut) {
    // info 未完成首次 layout 前不显示（防闪现在默认 bounds 位置）
    return;
  }
  if (visible) {
    if (!entry.view.getVisible()) {
      entry.view.setVisible(true);
    }
    // info 恢复可见时补刷挂起的 file:// 变更（对齐 VS Code 不可见挂起语义）
    entry.consumePendingFileReload?.();
    return;
  }
  // info 隐藏前留档占位截图（等待截图完成再隐藏，防止合成表面提前释放）
  await capturePlaceholderScreenshot(tabId);
  const win = entry.currentWindow;
  if (win && !win.isDestroyed() && entry.view.webContents.isFocused()) {
    win.webContents.focus();
  }
  entry.view.setVisible(false);
}

// info 将指定 tab 的视图挂载到目标窗口（浮层/多窗口防御性支持，当前单窗口场景近似 no-op）
export function attachEdgeViewToWindow(
  tabId: string,
  win: BrowserWindow,
): void {
  const entry = hostEntries.get(tabId);
  if (!entry || win.isDestroyed()) {
    return;
  }
  if (entry.currentWindow === win) {
    return;
  }
  if (entry.currentWindow && !entry.currentWindow.isDestroyed()) {
    entry.currentWindow.contentView.removeChildView(entry.view);
  }
  win.contentView.addChildView(entry.view);
  entry.currentWindow = win;
  // info 窗口关闭兜底：迁移宿主窗口后同样挂窗口销毁监听（仅当前窗口关闭才销毁）
  win.once('closed', () => {
    if (hostEntries.get(tabId)?.currentWindow === win) {
      destroyEdgeView(tabId);
    }
  });
  aiLogger.info(
    `[EdgeWebViewHost] 视图迁移窗口: tabId=${tabId}, windowId=${win.id}`,
  );
}

// info 同步 bounds 与可见态（对齐 VS Code layout：未 layout 不显示；隐藏时归还焦点到窗口）。
// info async：隐藏路径需先等待占位截图完成（见 capturePlaceholderScreenshot）
async function applyBounds(
  tabId: string,
  bounds: { x: number; y: number; width: number; height: number },
  visible: boolean,
): Promise<void> {
  const entry = hostEntries.get(tabId);
  if (!entry || entry.view.webContents.isDestroyed()) {
    return;
  }

  // info 隐藏时先在旧 bounds 下截图留档并等待完成（渲染层隐藏上报为零尺寸，
  // info setBounds(0,0) 后合成表面不可用，必须在缩尺寸前完成快照）
  if (!visible) {
    await capturePlaceholderScreenshot(tabId);
  }

  // info 坐标系：渲染层 getBoundingClientRect 相对渲染视口（DIP），渲染层铺满窗口内容区时
  // info 与 contentView 坐标一致；本项目 Edge 窗口宿主 zoom 固定 1（无工作台缩放），直接取整使用
  entry.view.setBounds({
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height),
  });
  entry.hasBeenLaidOut = true;

  // info 可见态：仅已 layout 才允许显示；隐藏时归还焦点
  entry.wantsVisible = visible;
  if (visible) {
    if (!entry.view.getVisible()) {
      entry.view.setVisible(true);
    }
  } else {
    const win = entry.currentWindow;
    if (win && !win.isDestroyed() && entry.view.webContents.isFocused()) {
      win.webContents.focus();
    }
    entry.view.setVisible(false);
  }
}

// info 重放最近一次渲染层 bounds（视图补建后补 layout：渲染层容器未再变化时无新
// info ResizeObserver 触发，不重放会停留默认 bounds 且因 hasBeenLaidOut=false 保持不可见）
export function reapplyLastViewBounds(tabId: string): void {
  const last = lastBoundsByTabId.get(tabId);
  if (!last) {
    return;
  }
  void applyBounds(tabId, last, last.visible);
}

// info 注册控制通道：edge:set-view-bounds（渲染层容器 bounds 上报）
export function ensureWebViewHostHandler(): void {
  if (boundsHandlerRegistered) {
    return;
  }
  boundsHandlerRegistered = true;

  // info 渲染层 EdgeWebView 占位容器 bounds 变化（首报/ResizeObserver/浮层遮罩）时同步视图
  ipcMain.on(
    'edge:set-view-bounds',
    (
      _event,
      params: {
        tabId: string;
        webContentsId?: number;
        x: number;
        y: number;
        width: number;
        height: number;
        visible: boolean;
      },
    ) => {
      const { tabId, x, y, width, height, visible } = params;
      if (!tabId) {
        return;
      }
      // info 先记录最近上报的 bounds（视图尚未创建/重建时序早于首报的场景可重放）
      lastBoundsByTabId.set(tabId, { x, y, width, height, visible });
      if (!hostEntries.has(tabId)) {
        return;
      }
      void applyBounds(tabId, { x, y, width, height }, visible);
    },
  );

  // info 渲染层卸载通知：销毁原生视图（渲染层关 tab / 页面卸载时触发）。
  // info preload sendMessage(channel, ...args) 展开约定：主进程直接收 (tabId) 字符串
  ipcMain.on('edge:view-destroy', (_event, tabId: string) => {
    if (tabId) {
      aiLogger.info(`[EdgeWebViewHost] 渲染层请求销毁视图: tabId=${tabId}`);
      destroyEdgeView(tabId);
    }
  });

  // info UI 建 tab 通知：渲染层手动建 tab（+ 按钮/书签/历史）时让主进程补建原生视图。
  // info agent 建视图走 edgeIpcBridge.createTab（主进程为源头），UI 建视图以渲染层为源头，此通道补齐反向链路。
  // info 注意 preload sendMessage(channel, ...args) 展开约定：主进程签名直接收 (payload) 单参数
  ipcMain.on(
    'edge:ui-create-tab',
    (event, params: { tabId: string; url: string; background?: boolean }) => {
      if (!params?.tabId || !params.url) {
        return;
      }
      // info 以 IPC 发送方窗口为宿主（内部 EdgePage 与 Edge 独立窗口并存时，
      // info resolveHostWindow 启发式会优先命中另一窗口的既有会话，导致视图挂错窗口）
      const senderWindow =
        BrowserWindow.fromWebContents(event.sender) ?? undefined;
      void import('./edgeIpcBridge').then(({ getEdgeIpcBridge }) =>
        getEdgeIpcBridge().adoptUiTab(
          params.tabId,
          params.url,
          params.background,
          senderWindow,
        ),
      );
    },
  );

  // info 渲染层页面卸载兜底：reload/关窗时 React 卸载清理不可靠（cleanup 不执行），
  // info 渲染层 EdgePage 在 beforeunload 中同步通知，主进程销毁挂载在该窗口上的全部视图
  // info （防孤儿原生视图白屏盖住页面，历史缺陷：主窗口刷新后 form 视图残留全屏）
  ipcMain.on('edge:page-unload', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) {
      return;
    }
    for (const [tid, entry] of hostEntries) {
      if (entry.currentWindow === win) {
        aiLogger.info(
          `[EdgeWebViewHost] 页面卸载兜底销毁视图: tabId=${tid}, windowId=${win.id}`,
        );
        destroyEdgeView(tid);
      }
    }
  });

  // info 视图操作通道：渲染层 EdgeWebViewRef 经此代理到主进程 webContents
  // info preload invokeMessage(channel, ...args) 展开约定：主进程直接收 (tabId, op, arg)
  ipcMain.handle(
    'edge:view-op',
    async (
      event,
      tabId: string,
      op: string,
      arg?: string,
    ): Promise<unknown> => {
      let entry = hostEntries.get(tabId);
      // info 残留的已销毁条目先释放（destroyed 事件未触发的兜底），否则 createEdgeView 幂等返回旧 id
      const liveWc = entry?.view.webContents;
      if (entry && (!liveWc || liveWc.isDestroyed())) {
        releaseEntry(tabId);
        entry = undefined;
      }
      // info 视图缺失/已销毁时自动重建（渲染层 tab 仍存活的场景：页面卸载兜底/窗口关闭等
      // info 路径销毁后渲染层重试操作），复用最近已知 URL 走 adoptUiTab 补建（与
      // info edge:ui-create-tab 同链路），不向渲染层抛错；无 URL 记录时才抛出原错误
      if (!entry) {
        const lastUrl = lastUrlByTabId.get(tabId);
        if (!lastUrl) {
          throw new Error('视图不存在或已销毁');
        }
        aiLogger.info(
          `[EdgeWebViewHost] 视图缺失自动重建: tabId=${tabId}, url=${lastUrl}, op=${op}`,
        );
        // info 以 IPC 发送方窗口为宿主重建（多窗口场景 resolveHostWindow 启发式会挂错窗口）
        const senderWindow =
          BrowserWindow.fromWebContents(event.sender) ?? undefined;
        const { getEdgeIpcBridge } = await import('./edgeIpcBridge');
        await getEdgeIpcBridge().adoptUiTab(
          tabId,
          lastUrl,
          false,
          senderWindow,
        );
        entry = hostEntries.get(tabId);
        if (!entry) {
          throw new Error('视图不存在或已销毁');
        }
      }
      const wc = entry.view.webContents;
      switch (op) {
        case 'stop':
          wc.stop();
          return Promise.resolve(true);
        case 'goBack':
          wc.goBack();
          // info 用户主动导航：置 explicit 标记（随下一次 did-navigate 消费）
          markExplicitNavigation(tabId);
          return Promise.resolve(true);
        case 'goForward':
          wc.goForward();
          markExplicitNavigation(tabId);
          return Promise.resolve(true);
        case 'loadURL':
          if (arg) {
            // info 记录最近已知 URL（视图缺失自动重建时复用）
            lastUrlByTabId.set(tabId, arg);
            // info 地址栏等用户主动导航：置 explicit 标记（随下一次 did-navigate 消费）
            markExplicitNavigation(tabId);
            void wc.loadURL(arg);
          }
          return Promise.resolve(true);
        case 'reload':
          // info arg === 'hard' 时绕过缓存硬刷新（对齐 VS Code reload(id, hard)）
          if (arg === 'hard') {
            wc.reloadIgnoringCache();
          } else {
            wc.reload();
          }
          return Promise.resolve(true);
        case 'setZoomIndex': {
          // info 离散档位缩放（对齐 VS Code setBrowserZoomIndex）：arg 为档位下标，按 host 持久化
          const idx = Number(arg);
          if (
            !Number.isInteger(idx) ||
            idx < 0 ||
            idx >= BROWSER_ZOOM_FACTORS.length
          ) {
            throw new Error(`无效缩放档位: ${arg}`);
          }
          try {
            const host = new URL(wc.getURL()).host;
            if (host) {
              zoomByHost.set(host, idx);
              // info 防抖落盘（应用重启后按站点恢复缩放）
              scheduleZoomFlush();
            }
          } catch {
            // info URL 解析失败时不持久化，仅应用当前视图
          }
          wc.setZoomFactor(BROWSER_ZOOM_FACTORS[idx]);
          // info 同步渲染层缩放指示（快捷键步进立即反馈 pill）
          emitGuestEvent(tabId, 'zoom-change', { zoomIndex: idx });
          return Promise.resolve(BROWSER_ZOOM_FACTORS[idx]);
        }
        case 'getZoomIndex': {
          // info 当前缩放档位（按 zoomFactor 反查最近档位；无 host 记录时返回默认档）
          try {
            const host = new URL(wc.getURL()).host;
            const stored = host ? zoomByHost.get(host) : undefined;
            if (stored !== undefined) {
              return Promise.resolve(stored);
            }
          } catch {
            // info 解析失败走 zoomFactor 反查
          }
          const factor = wc.getZoomFactor();
          let nearest = BROWSER_ZOOM_DEFAULT_INDEX;
          let bestDiff = Number.POSITIVE_INFINITY;
          BROWSER_ZOOM_FACTORS.forEach((f, i) => {
            const diff = Math.abs(f - factor);
            if (diff < bestDiff) {
              bestDiff = diff;
              nearest = i;
            }
          });
          return Promise.resolve(nearest);
        }
        case 'openDevTools':
          wc.openDevTools();
          return Promise.resolve(true);
        case 'toggleDevTools':
          // info toggle 语义：已开时关闭（对齐 VS Code toggleDevTools，修复 openDevTools 无法关闭的问题）
          wc.toggleDevTools();
          return Promise.resolve(true);
        case 'findInPage': {
          // info 页内查找：arg 为查找词或 { text, matchCase, forward, recompute }（对齐 VS Code findInPage 参数）
          if (!arg) {
            throw new Error('缺少查找词参数');
          }
          if (typeof arg === 'string') {
            const requestId = wc.findInPage(arg);
            return Promise.resolve(requestId);
          }
          const findArg = arg as {
            text?: string;
            matchCase?: boolean;
            forward?: boolean;
            recompute?: boolean;
          };
          if (!findArg.text) {
            throw new Error('缺少查找词参数');
          }
          const requestId = wc.findInPage(findArg.text, {
            matchCase: findArg.matchCase,
            forward: findArg.forward,
            // info findNext：recompute=false 时继续上次查找（Enter 下一处语义）
            findNext: findArg.recompute === false,
          });
          return Promise.resolve(requestId);
        }
        case 'stopFindInPage':
          // info 关闭查找条时保留选区（对齐 VS Code stopFindInPage(keepSelection=true) 语义）
          wc.stopFindInPage('keepSelection');
          return Promise.resolve(true);
        case 'getConsoleLogs':
          // info console 缓冲拉取（对齐 VS Code getConsoleLogs：join('\n') 字符串）
          return Promise.resolve(entry.consoleLogs.join('\n'));
        case 'getPlaceholderScreenshot':
          // info 切 tab 占位截图拉取（隐藏前留档的最近一帧；无缓存返回 null）
          return Promise.resolve(entry.lastScreenshot ?? null);
        case 'selectDevice': {
          // info 设备选择器决策回传：arg 为设备 ID（取消传 null/空）
          const pending = pendingDeviceRequests.get(tabId);
          if (!pending) {
            return Promise.resolve(false);
          }
          pendingDeviceRequests.delete(tabId);
          const deviceId = typeof arg === 'string' && arg ? arg : null;
          pending.resolve(deviceId);
          return Promise.resolve(true);
        }
        case 'setPermissionDecision': {
          // info 权限弹窗决策回传：arg 为 { granted, remember, permission, requestingOrigin }
          // info remember=true 时按 origin 记忆决策（同站点同权限不再弹窗，对齐 VS Code setPermissions）
          const pending = pendingPermissionRequests.get(tabId);
          if (!pending) {
            return Promise.resolve(false);
          }
          pendingPermissionRequests.delete(tabId);
          if (pending.timer) {
            clearTimeout(pending.timer);
          }
          const decisionArg = arg as
            | {
                granted?: boolean;
                remember?: boolean;
                permission?: string;
                requestingOrigin?: string;
              }
            | undefined;
          const granted = Boolean(decisionArg?.granted);
          if (
            decisionArg?.remember &&
            decisionArg.permission &&
            decisionArg.requestingOrigin
          ) {
            void import('../edgePlaywright/edgePlaywrightWire').then(
              ({ setEdgeSessionOriginPermission }) => {
                setEdgeSessionOriginPermission(
                  wc.session,
                  decisionArg.requestingOrigin as string,
                  decisionArg.permission as string,
                  granted,
                );
              },
            );
          }
          pending.resolve(granted);
          return Promise.resolve(true);
        }
        case 'getSelectedText':
          // info 获取当前选中文本（对齐 VS Code getSelectedText：加载中返回空串）
          if (wc.isLoading()) {
            return Promise.resolve('');
          }
          return wc
            .executeJavaScript('window.getSelection().toString()')
            .catch(() => '');
        case 'clearStorage':
          // info 清空 guest 分区 session 的存储数据（对齐 VS Code clearStorage 视图级语义）
          return wc.session
            .clearStorageData()
            .then(() => wc.session.clearCache())
            .then(() => true);
        case 'trustCertificate': {
          // info 信任自签名证书后自动 reload（对齐 VS Code trustCertificate 视图级语义）
          const certArg = arg as
            { host?: string; fingerprint?: string } | undefined;
          if (!certArg?.host || !certArg.fingerprint) {
            throw new Error('缺少证书信任参数');
          }
          void import('../edgePlaywright/edgePlaywrightWire').then(
            ({ trustEdgeSessionCertificate }) => {
              trustEdgeSessionCertificate(
                wc.session,
                certArg.host as string,
                certArg.fingerprint as string,
              );
              wc.reload();
            },
          );
          return Promise.resolve(true);
        }
        case 'untrustCertificate': {
          // info 撤销信任（对齐 VS Code untrustCertificate：撤销后断开旧证书连接）
          const certArg = arg as
            { host?: string; fingerprint?: string } | undefined;
          if (!certArg?.host || !certArg.fingerprint) {
            throw new Error('缺少证书撤销参数');
          }
          void import('../edgePlaywright/edgePlaywrightWire').then(
            ({ untrustEdgeSessionCertificate }) => {
              untrustEdgeSessionCertificate(
                wc.session,
                certArg.host as string,
                certArg.fingerprint as string,
              );
              // info 断开可能仍在用旧证书的连接（对齐 VS Code closeAllConnections）
              void wc.session.closeAllConnections().catch(() => {});
            },
          );
          return Promise.resolve(true);
        }
        case 'getState':
          // info 状态快照（对齐 VS Code getState：一次带全 url/title/导航态/loading 等）
          return Promise.resolve({
            url: wc.getURL(),
            title: wc.getTitle(),
            canGoBack: wc.navigationHistory.canGoBack(),
            canGoForward: wc.navigationHistory.canGoForward(),
            loading: wc.isLoading(),
            isDevToolsOpen: wc.isDevToolsOpened(),
            focused: wc.isFocused(),
            lastError: entry.lastError,
            lastScreenshot: entry.lastScreenshot,
            consoleLogs: entry.consoleLogs.length,
          });
        case 'enableElementSelection':
          // info 元素选择脚本复用渲染层同源模块（跨层引用同 bundle，无运行时依赖）
          return import('../../../../../../renderer/src/features/edge/components/AiSidebar/utils/elementSelectionScript').then(
            (m) => wc.executeJavaScript(m.createElementSelectionScript()),
          );
        case 'disableElementSelection':
          return import('../../../../../../renderer/src/features/edge/components/AiSidebar/utils/elementSelectionScript').then(
            (m) =>
              wc.executeJavaScript(m.createDisableElementSelectionScript()),
          );
        case 'executeJavaScript':
          if (!arg) {
            throw new Error('缺少脚本参数');
          }
          // info URL 协议白名单（对齐旧渲染层 executePageAction 的 CSP 防线）
          {
            const currentUrl = wc.getURL();
            if (
              currentUrl &&
              !currentUrl.startsWith('http://') &&
              !currentUrl.startsWith('https://')
            ) {
              throw new Error('CSP_BLOCKED: 当前页面协议不支持页面操作');
            }
            return wc.executeJavaScript(arg);
          }
        default:
          throw new Error(`未知视图操作: ${op}`);
      }
    },
  );

  // info 截图通道：主进程整页分段截图（对齐旧渲染层滚动分段 + 拼接逻辑，拼接改主进程完成）
  // info preload invokeMessage(channel, ...args) 展开约定：主进程直接收 (payload) 单参数
  ipcMain.handle(
    'edge:view-screenshot',
    async (_event, payload: { tabId: string }) => {
      return captureViewScreenshot(payload?.tabId ?? '');
    },
  );

  // info 键盘主通道：preload keydown 转发的宿主级按键 → 按来源 webContents 反查 tabId 转渲染层。
  // info preload sendMessage(channel, payload) 展开约定：主进程直接收 (payload) 单参数
  ipcMain.on(
    'edge:preload:key-command',
    (event, payload: KeyCommandPayload) => {
      const senderTabId = tabIdByContentsId.get(event.sender.id);
      if (!senderTabId || !payload?.key) {
        return;
      }
      emitGuestEvent(senderTabId, 'key-command', payload);
    },
  );

  aiLogger.info('[EdgeWebViewHost] bounds 控制通道已注册');
}

// info 诊断：当前托管视图清单（E2E/日志排查用）
export function getWebViewHostStats(): { tabIds: string[] } {
  return { tabIds: Array.from(hostEntries.keys()) };
}

// info 截图结果（渲染层 captureScreenshot 契约，buffer 以 base64 dataUrl 跨 IPC 传递）
type ViewScreenshotResult =
  | {
      success: true;
      dataUrl: string;
      rawBuffer: Uint8Array;
      width: number;
      height: number;
    }
  | { success: false; error: string; errorCode: string };

// info 带超时的 Promise 竞速（截图各阶段防卡死）
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('截图超时')), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// info 延迟工具
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// info 整页分段截图：滚动探测（自动发现 SPA 滚动容器）→ 分段 capturePage → nativeImage 拼接
async function captureViewScreenshot(
  tabId: string,
): Promise<ViewScreenshotResult> {
  const entry = hostEntries.get(tabId);
  const wc = entry?.view.webContents;
  if (!entry || !wc || wc.isDestroyed()) {
    return {
      success: false,
      error: 'WebView 未就绪',
      errorCode: 'WEBVIEW_NOT_READY',
    };
  }

  // info URL 协议白名单（对齐旧渲染层 captureScreenshot 的 CSP 防线）
  const currentUrl = wc.getURL();
  if (
    currentUrl &&
    !currentUrl.startsWith('http://') &&
    !currentUrl.startsWith('https://')
  ) {
    return {
      success: false,
      error: '当前页面协议不支持截图',
      errorCode: 'CSP_BLOCKED',
    };
  }

  const MAX_SCROLL = 15000;
  const CAPTURE_TIMEOUT = 15000;

  try {
    // ── Phase 1: 获取页面尺寸（自动发现滚动容器，滚动到底触发懒加载） ──
    const pageInfo: unknown = await withTimeout(
      wc.executeJavaScript(`
        (function(){
          var docEl = document.documentElement;
          var body = document.body;
          var ih = window.innerHeight || 0;

          // 从指定元素获取尺寸
          function meas(el) {
            if (!el) return null;
            try {
              var sh = Math.max(el.scrollHeight || 0, el.offsetHeight || 0);
              var pw = Math.max(el.clientWidth || 0, el.scrollWidth || 0);
              var cih = (el === docEl || el === body) ? ih : (el.clientHeight || ih);
              return { scrollHeight: sh, innerHeight: cih, pageWidth: pw };
            } catch(e) { return null; }
          }

          // 生成唯一 CSS 选择器
          function sel(el) {
            if (!el || el === docEl || el === body) return '';
            if (el.id) return '#' + CSS.escape(el.id);
            // 用 tag + class 构建（最多 2 个 class）
            var tag = el.tagName.toLowerCase();
            var cls = '';
            if (el.className && typeof el.className === 'string') {
              cls = el.className.trim().split(/\\s+/).filter(function(c){ return c.length > 0; }).slice(0,2).map(function(c){ return '.' + CSS.escape(c); }).join('');
            }
            return tag + cls;
          }

          // 查找实际滚动容器
          function findContainer() {
            var m;

            // 1. documentElement 本身就是可滚动的
            m = meas(docEl);
            if (m && m.scrollHeight > m.innerHeight + 2) {
              return { scrollSelector: '', scrollHeight: m.scrollHeight, innerHeight: m.innerHeight, pageWidth: m.pageWidth };
            }

            // 2. body 可滚动
            m = meas(body);
            if (m && m.scrollHeight > m.innerHeight + 2) {
              return { scrollSelector: '', scrollHeight: m.scrollHeight, innerHeight: m.innerHeight, pageWidth: m.pageWidth };
            }

            // 3. 常见 SPA 容器
            var common = document.querySelectorAll('#__next, #root, #app, #main, main, .main, [role="main"], #content, .content, #page-content, .page-content, #layout, .layout');
            for (var i = 0; i < common.length; i++) {
              m = meas(common[i]);
              if (m && m.scrollHeight > m.innerHeight + 2) {
                return { scrollSelector: sel(common[i]), scrollHeight: m.scrollHeight, innerHeight: m.innerHeight, pageWidth: m.pageWidth };
              }
            }

            // 4. 全局扫描 overflow:auto/scroll 元素（限制 500 个避免卡死）
            var all = docEl ? docEl.querySelectorAll('*') : [];
            var limit = Math.min(all.length, 500);
            var best = null, bestSh = 0, bestSel = '';
            for (var i = 0; i < limit; i++) {
              var el = all[i];
              if (el === body || !el) continue;
              try {
                var cs = window.getComputedStyle(el);
                var oy = cs.overflowY || '';
                if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2) {
                  if (el.scrollHeight > bestSh) { bestSh = el.scrollHeight; best = el; bestSel = sel(el); }
                }
              } catch(e) {}
            }
            if (best) {
              m = meas(best);
              return { scrollSelector: bestSel, scrollHeight: bestSh, innerHeight: m ? m.innerHeight : ih, pageWidth: m ? m.pageWidth : 0 };
            }

            // 5. 兜底：用 documentElement 的尺寸
            m = meas(docEl);
            return { scrollSelector: '', scrollHeight: Math.max(m ? m.scrollHeight : ih, ih), innerHeight: m ? m.innerHeight : ih, pageWidth: m ? m.pageWidth : 0 };
          }

          var info = findContainer();

          // 滚动到底部触发懒加载
          try {
            var scrollScript = info.scrollSelector
              ? '(function(){ var el = document.querySelector("' + info.scrollSelector + '"); if(el) el.scrollTop = el.scrollHeight; })()'
              : 'window.scrollTo(0, document.documentElement.scrollHeight || document.body.scrollHeight || 0)';
            eval(scrollScript);
          } catch(e) {}

          return new Promise(function(r){
            setTimeout(function(){
              // 懒加载后重新读取尺寸
              if (info.scrollSelector) {
                try {
                  var el = document.querySelector(info.scrollSelector);
                  if (el) { info.scrollHeight = Math.max(el.scrollHeight || 0, info.scrollHeight); }
                } catch(e) {}
              } else {
                info.scrollHeight = Math.max(document.documentElement.scrollHeight || 0, info.scrollHeight);
              }
              r(info);
            }, 500);
          });
        })()
      `),
      20000,
    );

    // 立刻回到顶部
    if (pageInfo && typeof pageInfo === 'object') {
      const scrollSelector = (pageInfo as Record<string, unknown>)
        .scrollSelector;
      if (
        scrollSelector &&
        typeof scrollSelector === 'string' &&
        scrollSelector.length > 0
      ) {
        wc.executeJavaScript(
          '(function(){ var el = document.querySelector("' +
            scrollSelector +
            '"); if(el) el.scrollTop = 0; })()',
        ).catch(() => {});
      } else {
        wc.executeJavaScript('window.scrollTo(0, 0)').catch(() => {});
      }
    }

    if (!pageInfo || typeof pageInfo !== 'object') {
      return {
        success: false,
        error: '获取页面尺寸失败',
        errorCode: 'DIMENSION_ERROR',
      };
    }

    const info = pageInfo as {
      scrollHeight: number;
      innerHeight: number;
      pageWidth: number;
      scrollSelector: string;
    };
    // eslint-disable-next-line prefer-const
    let pageHeight = info.scrollHeight;
    const viewportHeight = info.innerHeight;
    const scrollSelector = info.scrollSelector || '';

    // info 尺寸无效时降级为单次可视区域截图（undefined < 1 为 false，不能仅靠 < 1 判断）
    if (
      typeof pageHeight !== 'number' ||
      typeof viewportHeight !== 'number' ||
      !isFinite(pageHeight) ||
      !isFinite(viewportHeight) ||
      pageHeight < 1 ||
      viewportHeight < 1
    ) {
      pageHeight = 0;
    }

    // info 上限裁剪
    if (pageHeight > MAX_SCROLL) {
      pageHeight = MAX_SCROLL;
    }

    // ── Phase 2: 短页面（≤ 1.5 视口或尺寸无效）→ 单次截图 ──
    if (pageHeight <= viewportHeight * 1.5 || pageHeight < 1) {
      const image = await withTimeout(wc.capturePage(), CAPTURE_TIMEOUT);
      if (image.isEmpty()) {
        return {
          success: false,
          error: '截图内容为空',
          errorCode: 'WEBVIEW_NOT_READY',
        };
      }
      let target = image;
      const size = image.getSize();
      if (size.width > 1920) {
        target = image.resize({ width: 1920 });
      }
      const pngBuffer = target.toPNG();
      const finalSize = target.getSize();
      return {
        success: true,
        dataUrl: `data:image/png;base64,${pngBuffer.toString('base64')}`,
        rawBuffer: new Uint8Array(
          pngBuffer.buffer,
          pngBuffer.byteOffset,
          pngBuffer.byteLength,
        ),
        width: finalSize.width,
        height: finalSize.height,
      };
    }

    // ── Phase 3: 滚动分段截图 ──
    const numSegments = Math.ceil(pageHeight / viewportHeight);
    const lastSegRemaining = pageHeight - (numSegments - 1) * viewportHeight;
    const segments: Array<{
      image: Electron.NativeImage;
      cropHeight: number;
      width: number;
      height: number;
    }> = [];

    for (let i = 0; i < numSegments; i++) {
      // info 非最后一段滚到 i*viewportHeight；最后一段滚到底让底部留空以便裁剪
      let scrollY: number;
      if (i < numSegments - 1) {
        scrollY = Math.min(i * viewportHeight, pageHeight - viewportHeight);
      } else {
        scrollY = (numSegments - 1) * viewportHeight;
      }
      scrollY = Math.max(0, Math.floor(scrollY));

      // info 根据滚动容器类型选择滚动方法
      if (scrollSelector) {
        // eslint-disable-next-line no-await-in-loop
        await wc.executeJavaScript(
          `(function(){ var el = document.querySelector('${scrollSelector}'); if(el) el.scrollTop = ${scrollY}; })()`,
        );
      } else {
        // eslint-disable-next-line no-await-in-loop
        await wc.executeJavaScript(`window.scrollTo(0, ${scrollY})`);
      }
      // eslint-disable-next-line no-await-in-loop
      await delay(200);

      // eslint-disable-next-line no-await-in-loop
      const image = await withTimeout(wc.capturePage(), CAPTURE_TIMEOUT);
      if (image.isEmpty()) {
        throw new Error(`第 ${i + 1}/${numSegments} 段截图内容为空`);
      }

      let target = image;
      const size = image.getSize();
      if (size.width > 1920) {
        target = image.resize({ width: 1920 });
      }
      const finalSize = target.getSize();

      // info 计算本段有效内容高度（最后一段仅取剩余内容部分）
      let cropHeight = finalSize.height;
      if (i === numSegments - 1) {
        const proportion = lastSegRemaining / viewportHeight;
        cropHeight = Math.round(finalSize.height * proportion);
        cropHeight = Math.max(1, Math.min(cropHeight, finalSize.height));
      }

      segments.push({
        image: target,
        cropHeight,
        width: finalSize.width,
        height: finalSize.height,
      });
    }

    // info 回到顶部
    if (scrollSelector) {
      wc.executeJavaScript(
        `(function(){ var el = document.querySelector('${scrollSelector}'); if(el) el.scrollTop = 0; })()`,
      ).catch(() => {});
    } else {
      wc.executeJavaScript('window.scrollTo(0, 0)').catch(() => {});
    }

    // ── Phase 4: nativeImage 拼接（主进程原生合成，无 Canvas 依赖） ──
    const totalWidth = segments[0].width;
    const totalHeight = segments.reduce((sum, seg) => sum + seg.cropHeight, 0);

    const canvas = Buffer.alloc(totalWidth * totalHeight * 4);
    let drawY = 0;
    for (const seg of segments) {
      // info 每段按 cropHeight 逐行拷贝 BGRA 像素（nativeImage 为 BGRA 内存布局）
      const bitmap = seg.image.toBitmap();
      const segStride = seg.width * 4;
      const copyBytes = seg.cropHeight * segStride;
      bitmap.copy(canvas, drawY * totalWidth * 4, 0, copyBytes);
      drawY += seg.cropHeight;
    }

    // info 主进程合成 BGRA → NativeImage → PNG（addImageRepresentations 需经 toDataURL）
    const { nativeImage } = await import('electron');
    const composed = nativeImage.createFromBuffer(canvas, {
      width: totalWidth,
      height: totalHeight,
    });
    const finalPng = composed.toPNG();
    return {
      success: true,
      dataUrl: `data:image/png;base64,${finalPng.toString('base64')}`,
      rawBuffer: new Uint8Array(
        finalPng.buffer,
        finalPng.byteOffset,
        finalPng.byteLength,
      ),
      width: totalWidth,
      height: totalHeight,
    };
  } catch (err) {
    // info 异常回滚到顶部（同时尝试 window 和常见 SPA 容器）
    wc.executeJavaScript(
      `window.scrollTo(0, 0); try { ['#__next','#root','#app','main'].forEach(function(s){ var e=document.querySelector(s); if(e) e.scrollTop=0; }); } catch(e){}`,
    ).catch(() => {});
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message, errorCode: 'TIMEOUT' };
  }
}
