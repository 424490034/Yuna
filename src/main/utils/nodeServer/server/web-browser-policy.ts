import { WebContents, WebPreferences } from 'electron';
import {
  WEB_BROWSER_INITIAL_URL,
  WEB_BROWSER_PARTITION,
  WEB_BROWSER_USER_AGENT,
  normalizeWebBrowserHtmlFileUrl,
} from '../../../../shared/openclaw/web-browser';
import { logger } from '../../openclaw/utils/logger';

const DENY_WINDOW_OPEN = { action: 'deny' } as const;
const INERT_LINK_CSS = `
  a, area {
    color: inherit !important;
    cursor: inherit !important;
    pointer-events: none !important;
    text-decoration: none !important;
  }
`;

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

  /** 清理已被销毁的 guest 引用 */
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
    && params.allowpopups !== true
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

  /** will-attach-webview 处理：校验身份并加固 WebPreferences */
  const handleWillAttach = (
    event: Electron.Event,
    preferences: WebPreferences,
    params: Record<string, unknown>,
  ): void => {
    if (!isExpectedWebBrowserAttachment(params)) {
      logger.warn('[WebBrowser] Rejected webview attachment with unexpected identity');
      event.preventDefault();
      return;
    }

    if (!registry.beginAttachment()) {
      logger.warn('[WebBrowser] Rejected additional webview attachment');
      event.preventDefault();
      return;
    }

    attachmentPending = true;
    hardenWebBrowserPreferences(preferences);
  };

  /** did-attach-webview 处理：注册 guest 并安装导航/弹窗拦截 */
  const handleDidAttach = (_event: Electron.Event, guest: WebContents): void => {
    if (!attachmentPending) {
      logger.warn('[WebBrowser] Ignored attached guest without a reserved slot');
      return;
    }
    attachmentPending = false;

    if (guest.getType() !== 'webview' || guest.session !== browserSession) {
      logger.warn('[WebBrowser] Rejected attached guest with unexpected type or session');
      registry.cancelAttachment();
      return;
    }

    registry.completeAttachment(guest);
    if (!registry.owns(guest)) {
      logger.warn('[WebBrowser] Failed to register reserved guest');
      return;
    }

    guest.setUserAgent(WEB_BROWSER_USER_AGENT);

    // 记录当前已提交的本地 HTML URL，用于回退非法 in-page 导航
    let committedHtmlUrl = normalizeWebBrowserHtmlFileUrl(guest.getURL());
    let restoringCommittedUrl = false;

    /** 阻断所有页面导航（安全模型仅允许本地 HTML 首屏加载） */
    const blockPageNavigation = (
      details: Electron.Event<Electron.WebContentsWillFrameNavigateEventParams>,
    ): void => {
      logger.warn(`[WebBrowser] Blocked guest navigation to ${details.url}`);
      details.preventDefault();
    };

    /** 阻断非法的程序化导航（主框架非本地 HTML） */
    const stopInvalidProgrammaticNavigation = (
      details: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>,
    ): void => {
      if (!details.isMainFrame || normalizeWebBrowserHtmlFileUrl(details.url)) {
        return;
      }

      logger.warn(`[WebBrowser] Stopped invalid programmatic navigation to ${details.url}`);
      guest.stop();
    };

    /** 阻断所有重定向 */
    const blockRedirect = (
      details: Electron.Event<Electron.WebContentsWillRedirectEventParams>,
    ): void => {
      logger.warn(`[WebBrowser] Blocked guest redirect to ${details.url}`);
      details.preventDefault();
    };

    /** 窗口弹出处理：一律拒绝 */
    guest.setWindowOpenHandler(({ url }) => {
      logger.warn(`[WebBrowser] Blocked popup target ${url}`);
      return DENY_WINDOW_OPEN;
    });

    /** 注入 CSS 使链接视觉失效，避免误导用户点击 */
    const makeLinksVisuallyInert = (): void => {
      void guest.insertCSS(INERT_LINK_CSS, { cssOrigin: 'user' }).catch((error) => {
        logger.warn('[WebBrowser] Failed to neutralize HTML links:', error);
      });
    };

    /** 记录已提交的本地 HTML URL，清除回退标记 */
    const rememberCommittedHtml = (_event: Electron.Event, url: string): void => {
      const normalizedUrl = normalizeWebBrowserHtmlFileUrl(url);
      if (normalizedUrl) {
        committedHtmlUrl = normalizedUrl;
      }
      restoringCommittedUrl = false;
    };

    /** 回退非法的 in-page 导航到已提交的本地 HTML */
    const restoreAfterInPageNavigation = (
      _event: Electron.Event,
      url: string,
      isMainFrame: boolean,
    ): void => {
      if (!isMainFrame || !committedHtmlUrl || url === committedHtmlUrl || restoringCommittedUrl) {
        return;
      }

      restoringCommittedUrl = true;
      logger.warn(`[WebBrowser] Reverting blocked in-page navigation to ${url}`);
      void guest.loadURL(committedHtmlUrl).catch((error) => {
        restoringCommittedUrl = false;
        logger.warn(`[WebBrowser] Failed to restore local HTML preview ${committedHtmlUrl}:`, error);
      });
    };

    /** 卸载所有 guest 事件监听并重置弹窗处理器 */
    let cleaned = false;
    const cleanup = (): void => {
      if (cleaned) {
        return;
      }
      cleaned = true;

      guest.off('will-frame-navigate', blockPageNavigation);
      guest.off('did-start-navigation', stopInvalidProgrammaticNavigation);
      guest.off('will-redirect', blockRedirect);
      guest.off('did-finish-load', makeLinksVisuallyInert);
      guest.off('did-navigate', rememberCommittedHtml);
      guest.off('did-navigate-in-page', restoreAfterInPageNavigation);
      guest.off('destroyed', cleanup);
      if (!guest.isDestroyed()) {
        guest.setWindowOpenHandler(() => DENY_WINDOW_OPEN);
      }
      if (cleanupGuestPolicy === cleanup) {
        cleanupGuestPolicy = null;
      }
    };

    guest.on('will-frame-navigate', blockPageNavigation);
    guest.on('did-start-navigation', stopInvalidProgrammaticNavigation);
    guest.on('will-redirect', blockRedirect);
    guest.on('did-finish-load', makeLinksVisuallyInert);
    guest.on('did-navigate', rememberCommittedHtml);
    guest.on('did-navigate-in-page', restoreAfterInPageNavigation);
    guest.once('destroyed', cleanup);
    cleanupGuestPolicy = cleanup;
  };

  embedder.on('will-attach-webview', handleWillAttach);
  embedder.on('did-attach-webview', handleDidAttach);

  /** 卸载 embedder 事件监听并清理 guest 策略 */
  return () => {
    embedder.off('will-attach-webview', handleWillAttach);
    embedder.off('did-attach-webview', handleDidAttach);
    attachmentPending = false;
    registry.cancelAttachment();
    cleanupGuestPolicy?.();
  };
}
