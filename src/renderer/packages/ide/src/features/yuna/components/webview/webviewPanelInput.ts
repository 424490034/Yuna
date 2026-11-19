/**
 * webview 面板输入：官方 WebviewInput 的最小消费面（标题、图标、分组与销毁）。
 */

import type { IdeWebviewElement } from './webviewElement';

/** 面板输入（官方 WebviewInput 的最小消费面） */
export class IdeWebviewPanelInput {
  /** 面板句柄 */
  readonly panelId: string;
  /** 扩展声明视图类型 */
  readonly viewType: string;
  /** webview 实例 */
  readonly webview: IdeWebviewElement;
  /** 展示标题 */
  private titleValue: string;
  /** 图标路径 */
  private iconPathValue: unknown;
  /** 是否已销毁 */
  private disposedValue = false;

  constructor(
    panelId: string,
    viewType: string,
    webview: IdeWebviewElement,
    title: string,
    iconPath: unknown,
    private readonly onDisposed: () => void,
  ) {
    this.panelId = panelId;
    this.viewType = viewType;
    this.webview = webview;
    this.titleValue = title;
    this.iconPathValue = iconPath;
  }

  /** 是否已销毁 */
  isDisposed(): boolean {
    return this.disposedValue;
  }

  /** 取标题（官方 getName 语义） */
  getName(): string {
    return this.titleValue;
  }

  /** 设置标题 */
  setWebviewTitle(value: string): void {
    this.titleValue = value;
    this.webview.setTitle(value);
  }

  /** 图标路径 */
  get iconPath(): unknown {
    return this.iconPathValue;
  }

  /** 图标路径 */
  set iconPath(value: unknown) {
    this.iconPathValue = value;
  }

  /** 分组更新（tab 池自行管理分组，本实现只保留签名） */
  updateGroup(_group: unknown): void {
    /* 分组由宿主 tab 池维护 */
  }

  /** 销毁面板（先销毁 webview，再通知宿主清理） */
  dispose(): void {
    if (this.disposedValue) {
      return;
    }
    this.disposedValue = true;
    try {
      this.webview.dispose();
    } finally {
      this.onDisposed();
    }
  }
}

/** 生成面板句柄 */
export function generatePanelId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* 环境不支持 randomUUID 时回退 */
  }
  return `webview-panel-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
