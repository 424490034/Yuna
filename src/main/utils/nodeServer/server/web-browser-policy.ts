import { WebContents, webContents } from 'electron';

/**
 * WebBrowserGuestRegistry 管理 <webview> 标签的 guest WebContents 生命周期。
 * 以 tabId 为键，存储每个 <webview> 对应的 WebContents id。
 */
export class WebBrowserGuestRegistry {
  private registry = new Map<string, number>();

  /** 标记开始附加 tab，等待 did-attach-webview 事件 */
  beginAttachment(tabId: string): void {
    // 预留，后续可在 did-attach-webview 前设置状态
  }

  /** 完成附加，将 guest WebContents 注册到 registry */
  completeAttachment(tabId: string, guestWebContents: WebContents): void {
    this.registry.set(tabId, guestWebContents.id);
  }

  /** 取消附加 */
  cancelAttachment(tabId: string): void {
    this.registry.delete(tabId);
  }

  /** 获取 tabId 对应的 guest WebContents */
  getGuest(tabId: string): WebContents | undefined {
    const id = this.registry.get(tabId);
    if (id === undefined) return undefined;
    return webContents.fromId(id);
  }

  /** 移除 tab 注册 */
  removeGuest(tabId: string): void {
    this.registry.delete(tabId);
  }
}

/** 全局单例 */
export const webBrowserGuestRegistry = new WebBrowserGuestRegistry();

/**
 * 为主窗口的 WebContents 安装 webview 安全策略。
 * 在 did-attach-webview 事件中加固配置。
 */
export function installWebBrowserGuestPolicy(mainWebContents: WebContents): void {
  mainWebContents.on('did-attach-webview', (_event, webContents) => {
    // 阻止 <webview> 弹出新窗口
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}