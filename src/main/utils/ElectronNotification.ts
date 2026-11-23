import {
  Notification,
  NotificationConstructorOptions,
  BrowserWindow,
  screen,
} from 'electron';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { RESOURCES_PATH_ICON } from '../config/config';
import { dynamicLogCreate } from './logger';

/** 通知模块日志器（惰性创建：模块加载期不强制消费方提供 logger 完整实现） */
let logger: ReturnType<typeof dynamicLogCreate> | null = null;

/** 获取通知日志器（首次使用时创建，通知失败必须留痕，禁止静默吞错） */
const getLogger = (): ReturnType<typeof dynamicLogCreate> =>
  (logger ??= dynamicLogCreate('ElectronNotification'));

export function sendNotification({
  title,
  body,
}: NotificationConstructorOptions) {
  const notification = new Notification({
    title,
    body,
    icon: RESOURCES_PATH_ICON,
  });

  notification.show();
}

/** 通知窗宽度（DIP） */
const NOTIFY_WINDOW_WIDTH = 345;
/** 通知窗高度（DIP）：标题 + 两行正文的紧凑卡片 */
const NOTIFY_WINDOW_HEIGHT = 76;
/** 通知窗与屏幕右/下边缘的间距 */
const NOTIFY_MARGIN = 20;
/** 同屏最多同时展示的通知窗数量（超出关闭最早一条） */
const NOTIFY_MAX_VISIBLE = 4;
/** 通知窗之间的垂直堆叠间距 */
const NOTIFY_STACK_GAP = 10;
/** 通知自动关闭时长（毫秒） */
const NOTIFY_DURATION_MS = 5000;

/** 已激活通知窗条目（窗口句柄 + 自动关闭定时器） */
interface ActiveNotifyEntry {
  window: BrowserWindow;
  closeTimer: ReturnType<typeof setTimeout>;
}

/** 当前展示中的通知窗（队首为最新，自右下角向上堆叠） */
let activeNotifyEntries: ActiveNotifyEntry[] = [];

/** 通知窗参数（对外契约，保持历史调用方签名不变） */
interface WinNotificationOptions {
  title: string;
  body: string;
  /** 是否到时自动关闭（默认 true） */
  autoClose?: boolean;
  /** 左侧图标路径（默认应用图标） */
  icon?: string;
  /** 点击通知卡片回调（携带窗口 id） */
  onClick?: (id: number) => void;
}

/**
 * 任务完成/交互提醒等系统通知（自研 BrowserWindow toast）：
 * 右下角堆叠、不抢焦点、支持点击回调。
 */
export function winNotification(options: WinNotificationOptions): void {
  tryWinNotification(options);
}

/**
 * 展示系统通知并返回是否成功
 * 供需要展示失败原因的业务读取，其他调用方可继续使用 winNotification
 * @param options 通知参数
 * @returns 是否成功展示
 */
export function tryWinNotification({
  title,
  body,
  autoClose = true,
  icon,
  onClick,
}: WinNotificationOptions): boolean {
  try {
    return showNotifyWindow({
      title,
      body,
      iconDataUrl: resolveIconDataUrl(icon || RESOURCES_PATH_ICON),
      autoClose,
      onClick,
    });
  } catch (error) {
    // info 通知失败仅记录日志，不影响业务主链路（窗口/屏幕 API 异常场景）
    getLogger().warn('[winNotification] 通知窗展示失败', error as Error);
    return false;
  }
}

/** 在当前光标所在显示器右下角弹出通知窗（多屏安全，异常回退主屏） */
function showNotifyWindow(options: {
  title: string;
  body: string;
  iconDataUrl: string;
  autoClose: boolean;
  onClick?: (id: number) => void;
}): boolean {
  // info 定位显示器：光标所在屏优先，读取失败回退主屏，仍失败用保守默认值
  let workArea: Electron.Rectangle = { x: 0, y: 0, width: 1280, height: 720 };
  try {
    workArea = (
      screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) ??
      screen.getPrimaryDisplay()
    ).workArea;
  } catch {
    // info screen 不可用（极端环境）时使用默认工作区，通知仍可展示
  }
  // info 超量淘汰：达到同时展示上限时先关闭最早一条（队尾最旧）
  while (activeNotifyEntries.length >= NOTIFY_MAX_VISIBLE) {
    closeNotifyEntry(activeNotifyEntries[activeNotifyEntries.length - 1]);
  }
  // info 堆叠位置：右下角自下而上排布（队首 index 0 在最底部）
  const x = workArea.x + workArea.width - NOTIFY_WINDOW_WIDTH - NOTIFY_MARGIN;
  const y =
    workArea.y +
    workArea.height -
    NOTIFY_MARGIN -
    NOTIFY_WINDOW_HEIGHT -
    activeNotifyEntries.length * (NOTIFY_WINDOW_HEIGHT + NOTIFY_STACK_GAP);
  const win = new BrowserWindow({
    width: NOTIFY_WINDOW_WIDTH,
    height: NOTIFY_WINDOW_HEIGHT,
    x,
    y,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    show: false,
    hasShadow: false,
    transparent: true,
    icon: RESOURCES_PATH_ICON,
    // info 通知窗无输入面：关闭 Node 集成最小化攻击面（内容为内联静态页）
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  try {
    const windowId = win.id;
    // info 点击链路（零 IPC 通路）：页面点击 → window.close() 触发 close 事件；
    // info 超时/超量回收走 destroy() 不触发 close，两条路径天然互斥
    if (options.onClick) {
      const { onClick } = options;
      win.on('close', (event: Electron.Event) => {
        // info 仅拦页面发起的首个关闭请求，拦完立即销毁回收
        event.preventDefault();
        if (!win.isDestroyed()) {
          win.destroy();
        }
        try {
          onClick(windowId);
        } catch {
          // info 业务回调异常不影响通知窗回收
        }
      });
    }
    // info 窗口销毁时从激活列表移除并收拢剩余通知
    win.on('closed', () => {
      removeNotifyEntryAndRestack(win);
    });
    // info 加载内联 data: 页面：零文件依赖，规避 file:// CORS 与打包资源路径问题
    void win
      .loadURL(
        buildNotificationDataUrl(
          options.title,
          options.body,
          options.iconDataUrl,
        ),
      )
      .catch((error: unknown) => {
        // info 页面加载失败只记录日志，不影响通知窗回收
        getLogger().warn('[winNotification] 通知页加载失败', error as Error);
      });
    // info 不抢焦点展示：通知出现在失焦场景，必须静默
    win.showInactive();
    // info 自动关闭到点回收（autoClose=false 时常驻，与原库语义一致）
    const closeTimer = options.autoClose
      ? setTimeout(() => {
          destroyNotifyWindow(win);
        }, NOTIFY_DURATION_MS)
      : setTimeout(() => {}, 0);
    activeNotifyEntries.unshift({ window: win, closeTimer });
    return true;
  } catch (error) {
    // info 初始化失败时销毁已创建窗口，避免残留不可见窗口
    if (!win.isDestroyed()) {
      win.destroy();
    }
    getLogger().warn('[winNotification] 通知窗初始化失败', error as Error);
    return false;
  }
}

/** 销毁通知窗（清理定时器；closed 监听完成列表清理与重排） */
function destroyNotifyWindow(window: BrowserWindow): void {
  const entry = activeNotifyEntries.find((item) => item.window === window);
  if (entry) {
    clearTimeout(entry.closeTimer);
  }
  if (!window.isDestroyed()) {
    window.destroy();
  }
}

/** 关闭指定条目（超量淘汰：清定时器并销毁窗口） */
function closeNotifyEntry(entry: ActiveNotifyEntry): void {
  clearTimeout(entry.closeTimer);
  if (!entry.window.isDestroyed()) {
    entry.window.destroy();
  }
}

/** 移除已销毁窗口的条目并重排剩余通知位置（不留堆叠空洞） */
function removeNotifyEntryAndRestack(window: BrowserWindow): void {
  activeNotifyEntries = activeNotifyEntries.filter(
    (item) => item.window !== window,
  );
  activeNotifyEntries.forEach((item, index) => {
    try {
      const { workArea } = screen.getPrimaryDisplay();
      const y =
        workArea.y +
        workArea.height -
        NOTIFY_MARGIN -
        NOTIFY_WINDOW_HEIGHT -
        index * (NOTIFY_WINDOW_HEIGHT + NOTIFY_STACK_GAP);
      item.window.setPosition(
        workArea.x + workArea.width - NOTIFY_WINDOW_WIDTH - NOTIFY_MARGIN,
        y,
      );
    } catch {
      // info 重排定位异常静默（视觉位置次要，不影响通知功能）
    }
  });
}

/** 文案 HTML 转义（title/body 可能含工具命令、错误消息等任意文本） */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 图标路径 → base64 data URL 缓存（通知频繁弹出时避免重复读盘） */
const iconDataUrlCache = new Map<string, string>();

/** 读取图标文件并转为 base64 data URL（失败返回空串，页面隐藏图标区域） */
function resolveIconDataUrl(iconPath: string): string {
  const cached = iconDataUrlCache.get(iconPath);
  if (cached !== undefined) {
    return cached;
  }
  let dataUrl = '';
  try {
    const ext = extname(iconPath).toLowerCase();
    // info .ico 在 Chromium 渲染层可直出，MIME 统一按扩展名映射
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : ext === '.svg'
            ? 'image/svg+xml'
            : 'image/x-icon';
    dataUrl = `data:${mime};base64,${readFileSync(iconPath).toString('base64')}`;
  } catch (error) {
    // info 图标缺失不阻断通知：返回空串由页面隐藏图标列
    getLogger().warn(
      '[winNotification] 图标读取失败，通知降级为无图标',
      error as Error,
    );
  }
  iconDataUrlCache.set(iconPath, dataUrl);
  return dataUrl;
}

/** 构建通知窗内联页面（Yuna 深色卡片风；文案转义内联，点击经 window.close 回传） */
function buildNotificationDataUrl(
  title: string,
  body: string,
  iconDataUrl: string,
): string {
  const hasIcon = iconDataUrl.length > 0;
  // info data: 页面为 opaque origin，禁止加载本地文件资源——图标必须 base64 内联
  const safeIcon = escapeHtml(iconDataUrl);
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    background: transparent;
    overflow: hidden;
    height: 100%;
    font-family: 'Segoe UI', 'Microsoft YaHei', sans-serif;
  }
  .card {
    height: 68px;
    margin: 4px;
    display: grid;
    grid-template-columns: 36px 1fr;
    gap: 10px;
    align-items: center;
    padding: 0 12px;
    background: #1f1f1f;
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 10px;
    cursor: pointer;
    user-select: none;
  }
  .card.noIcon { grid-template-columns: 1fr; padding-left: 16px; }
  .card img { width: 32px; height: 32px; border-radius: 6px; }
  .text { overflow: hidden; }
  .title {
    font-size: 13px;
    font-weight: 600;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .body {
    margin-top: 3px;
    font-size: 12px;
    line-height: 1.4;
    color: rgba(255,255,255,0.65);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-all;
  }
</style>
</head>
<body>
  <div class="card${hasIcon ? '' : ' noIcon'}" id="card">
    ${hasIcon ? `<img src="${safeIcon}" alt="">` : ''}
    <div class="text">
      <div class="title">${escapeHtml(title)}</div>
      <div class="body">${escapeHtml(body)}</div>
    </div>
  </div>
  <script>
    // info 点击卡片即关闭窗口：主进程在 close 事件拦截并触发业务点击回调
    document.getElementById('card').addEventListener('click', () => {
      window.close();
    });
  </script>
</body>
</html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

/** 测试专用：清空激活通知窗列表与图标缓存（不触碰真实窗口） */
export function __resetNotificationWindowsForTest(): void {
  activeNotifyEntries = [];
  iconDataUrlCache.clear();
}
