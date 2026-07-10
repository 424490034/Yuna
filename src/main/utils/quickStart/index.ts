import { app, BrowserWindow } from 'electron';
import { aria2Logger } from '../logger';
import { extractQuickStartUrlsFromArgv } from './extractQuickStartUrls';
import { quickStartAddUriTasks } from './quickStartAria2';

type HandleUrlsOptions = {
  /** 是否允许拉起主窗口（例如 --openAsHidden 场景不希望弹窗） */
  allowShowWindow: boolean;
};

const pendingUrls: string[] = [];
let processing = false;

function pushPendingUrls(urls: string[]) {
  urls.forEach((url) => {
    if (!pendingUrls.includes(url)) {
      pendingUrls.push(url);
    }
  });
}

async function handleUrls(
  urls: string[],
  mainWindow: BrowserWindow | null,
  options: HandleUrlsOptions,
): Promise<boolean> {
  if (urls.length === 0) {
    return false;
  }

  // 避免并发：协议多次触发时按队列串行执行
  if (processing) {
    pushPendingUrls(urls);
    return true;
  }

  processing = true;
  try {
    // 记录一条简化日志，避免把完整 magnet 作为日志内容输出过长
    aria2Logger.info('[QuickStart] 收到外部下载链接', {
      count: urls.length,
      preview: urls.map((u) => u.slice(0, 80)),
    });

    await quickStartAddUriTasks(urls);

    if (mainWindow && options.allowShowWindow) {
      if (!mainWindow.isVisible()) {
        mainWindow.show();
      }
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }

    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    aria2Logger.warn('[QuickStart] 处理外部下载链接失败:', message);
    return true;
  } finally {
    processing = false;

    // 处理期间如果又进来了新的链接，继续消费队列
    if (pendingUrls.length > 0) {
      const next = pendingUrls.splice(0, pendingUrls.length);
      void handleUrls(next, mainWindow, options);
    }
  }
}

/**
 * 初始化快速启动能力
 *
 * 说明：
 * - macOS 使用 open-url 事件接收协议唤起
 * - Windows 通常通过 argv 传递（见 handleQuickStartArgv）
 */
export function initQuickStart(): void {
  app.on('open-url', (event, url) => {
    // macOS：必须 preventDefault，否则可能由系统继续处理
    event.preventDefault();

    // 此时可能还没创建窗口，先缓存，等窗口就绪后再处理
    pushPendingUrls([url]);
  });
}

/**
 * 在主窗口就绪后，处理 open-url 事件缓存的链接
 */
export async function flushQuickStartPending(
  mainWindow: BrowserWindow | null,
): Promise<void> {
  if (pendingUrls.length === 0) {
    return;
  }
  const urls = pendingUrls.splice(0, pendingUrls.length);
  await handleUrls(urls, mainWindow, { allowShowWindow: true });
}

/**
 * 处理 argv 中携带的外部下载链接
 *
 * Windows 下：浏览器点击 magnet 链接弹出"打开 Yuna"后，系统会以 argv 形式把 magnet 传入。
 */
export async function handleQuickStartArgv(
  argv: string[],
  mainWindow: BrowserWindow | null,
): Promise<boolean> {
  const urls = extractQuickStartUrlsFromArgv(argv);

  const allowShowWindow = argv.indexOf('--openAsHidden') < 0;
  return handleUrls(urls, mainWindow, { allowShowWindow });
}

