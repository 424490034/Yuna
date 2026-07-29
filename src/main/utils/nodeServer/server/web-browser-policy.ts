import { WebContents, WebPreferences } from 'electron';
import {
  WEB_BROWSER_INITIAL_URL,
  WEB_BROWSER_PARTITION,
  WEB_BROWSER_USER_AGENT,
  normalizeWebBrowserTopLevelUrl,
} from '../../../../shared/openclaw/web-browser';

const DENY_WINDOW_OPEN = { action: 'deny' } as const;

/**
 * WebBrowserGuestRegistry 管理 <webview> 的 guest WebContents 生命周期。
 * 同一时间仅允许一个活跃 guest，通过 pendingAttachment 机制防止并发附加。
 */
export class WebBrowserGuestRegistry {
  private guest: WebContents | null = null;
  private pendingAttachment = false;

  /** 标记开始附加 tab，返回是否允许继续 */
  beginAttachment(): boolean {
    this.dropDestroyedGuest();
    if (this.pendingAttachment || this.guest) {
      return false;
    }
    this.pendingAttachment = true;
    return true;
  }

  /** 完成附加，注册 guest 并监听 destroyed 事件 */
  completeAttachment(guest: WebContents): void {
    if (!this.pendingAttachment || this.guest) {
      return;
    }
    this.pendingAttachment = false;
    this.guest = guest;
    guest.once('destroyed', () => {
      if (this.guest === guest) {
        this.guest = null;
      }
    });
  }

  /** 取消附加 */
  cancelAttachment(): void {
    this.pendingAttachment = false;
  }

  /** 获取当前 guest WebContents */
  current(): WebContents | null {
    this.dropDestroyedGuest();
    return this.guest;
  }

  /** 获取当前 guest（兼容 tabId 参数接口） */
  getGuest(_tabId?: string): WebContents | undefined {
    return this.current() ?? undefined;
  }

  /** 检查是否拥有指定的 WebContents */
  owns(contents: WebContents | null): boolean {
    return contents !== null && this.current() === contents;
  }

  /** 是否有活跃的 guest */
  hasLiveGuest(): boolean {
    return this.current() !== null;
  }

  private dropDestroyedGuest(): void {
    if (this.guest?.isDestroyed()) {
      this.guest = null;
    }
  }
}

/** 全局单例 */
export const webBrowserGuestRegistry = new WebBrowserGuestRegistry();

/**
 * 校验 webview 附加参数是否与预期一致。
 * 防止非白名单的 webview 附加到主窗口。
 */
export function isExpectedWebBrowserAttachment(
  params: Record<string, unknown>,
): boolean {
  return params.partition === WEB_BROWSER_PARTITION
    && params.src === WEB_BROWSER_INITIAL_URL
    && params.useragent === WEB_BROWSER_USER_AGENT
    && params.allowpopups === true
    && params.preload === '';
}

/**
 * 加固 webview 的 WebPreferences，关闭所有 Node.js 集成。
 */
export function hardenWebBrowserPreferences(preferences: WebPreferences): void {
  delete preferences.preload;
  preferences.nodeIntegration = false;
  preferences.nodeIntegrationInSubFrames = false;
  preferences.nodeIntegrationInWorker = false;
  preferences.plugins = false;
  preferences.allowRunningInsecureContent = false;
  preferences.contextIsolation = true;
  preferences.sandbox = true;
  preferences.webSecurity = true;
}

/**
 * 为主窗口的 WebContents 安装 webview 安全策略。
 * 包括 will-attach-webview 身份校验、WebPreferences 加固、导航拦截、窗口弹出管理。
 * 返回 cleanup 函数用于卸载策略。
 */
export function installWebBrowserGuestPolicy(
  embedder: WebContents,
  options: {
    browserSession: Electron.Session;
    registry: WebBrowserGuestRegistry;
  },
): () => void {
  const { browserSession, registry } = options;
  let attachmentPending = false;
  let cleanupGuestPolicy: (() => void) | null = null;

  const handleWillAttach = (
    event: Electron.Event,
    preferences: WebPreferences,
    params: Record<string, unknown>,
  ): void => {
    if (!isExpectedWebBrowserAttachment(params)) {
      console.warn('[WebBrowser] Rejected webview attachment with unexpected identity');
      event.preventDefault();
      return;
    }

    if (!registry.beginAttachment()) {
      console.warn('[WebBrowser] Rejected additional webview attachment');
      event.preventDefault();
      return;
    }

    attachmentPending = true;
    hardenWebBrowserPreferences(preferences);
  };

  const handleDidAttach = (_event: Electron.Event, guest: WebContents): void => {
    if (!attachmentPending) {
      console.warn('[WebBrowser] Ignored attached guest without a reserved slot');
      return;
    }
    attachmentPending = false;

    if (guest.getType() !== 'webview' || guest.session !== browserSession) {
      console.warn('[WebBrowser] Rejected attached guest with unexpected type or session');
      registry.cancelAttachment();
      return;
    }

    registry.completeAttachment(guest);
    if (!registry.owns(guest)) {
      console.warn('[WebBrowser] Failed to register reserved guest');
      return;
    }

    guest.setUserAgent(WEB_BROWSER_USER_AGENT);

    // 拦截不允许的顶级导航
    const rejectDisallowedNavigation = (
      details: Electron.Event<Electron.WebContentsWillNavigateEventParams>,
    ): void => {
      if (!details.isMainFrame || normalizeWebBrowserTopLevelUrl(details.url) !== null) {
        return;
      }
      console.warn(`[WebBrowser] Blocked top-level navigation to ${details.url}`);
      details.preventDefault();
    };

    // 拦截不允许的顶级重定向
    const rejectDisallowedRedirect = (
      details: Electron.Event<Electron.WebContentsWillRedirectEventParams>,
    ): void => {
      if (!details.isMainFrame || normalizeWebBrowserTopLevelUrl(details.url) !== null) {
        return;
      }
      console.warn(`[WebBrowser] Blocked top-level redirect to ${details.url}`);
      details.preventDefault();
    };

    // 窗口弹出处理：同标签加载回退
    guest.setWindowOpenHandler(({ url }) => {
      const target = normalizeWebBrowserTopLevelUrl(url);
      if (!target || !registry.owns(guest)) {
        console.warn(`[WebBrowser] Blocked popup target ${url}`);
        return DENY_WINDOW_OPEN;
      }
      void guest.loadURL(target).catch((error) => {
        console.warn(`[WebBrowser] Failed to load popup target ${target}:`, error);
      });
      return DENY_WINDOW_OPEN;
    });

    let cleaned = false;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      guest.off('will-navigate', rejectDisallowedNavigation);
      guest.off('will-redirect', rejectDisallowedRedirect);
      guest.off('destroyed', cleanup);
      if (!guest.isDestroyed()) {
        guest.setWindowOpenHandler(() => DENY_WINDOW_OPEN);
      }
      if (cleanupGuestPolicy === cleanup) {
        cleanupGuestPolicy = null;
      }
    };

    guest.on('will-navigate', rejectDisallowedNavigation);
    guest.on('will-redirect', rejectDisallowedRedirect);
    guest.once('destroyed', cleanup);
    cleanupGuestPolicy = cleanup;
  };

  embedder.on('will-attach-webview', handleWillAttach);
  embedder.on('did-attach-webview', handleDidAttach);

  return () => {
    embedder.off('will-attach-webview', handleWillAttach);
    embedder.off('did-attach-webview', handleDidAttach);
    attachmentPending = false;
    registry.cancelAttachment();
    cleanupGuestPolicy?.();
  };
}