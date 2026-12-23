/**
 * webview 视图描述与实例：承载标题、描述、徽标、可见性与销毁通知。
 */

import type { IdeWebviewElement } from './webviewElement';
import { SimpleEmitter } from './emitter';

/** 供宿主渲染的 webview 视图描述 */
export interface IdeWebviewViewDescriptor {
  /** 扩展声明视图类型 */
  readonly viewType: string;
  /** 视图标题 */
  readonly title: string;
  /** 视图描述 */
  readonly description?: string;
  /** 视图徽标 */
  readonly badge?: unknown;
  /** webview 实例 */
  readonly webview: IdeWebviewElement;
  /** 当前是否可见 */
  readonly isVisible: boolean;
  /** 订阅描述变更（标题/描述/徽标） */
  subscribe(listener: () => void): () => void;
  /** 取变更版本号（供 useSyncExternalStore） */
  getVersion(): number;
  /** 显示并聚焦视图 */
  show(preserveFocus?: boolean): void;
}

/** webview 视图实例（同时作为官方 resolver 入参） */
export class IdeWebviewView implements IdeWebviewViewDescriptor {
  /** 扩展声明视图类型 */
  readonly viewType: string;
  /** webview 实例 */
  readonly webview: IdeWebviewElement;
  /** 视图标题 */
  private titleValue: string;
  /** 视图描述 */
  private descriptionValue: string | undefined;
  /** 视图徽标 */
  private badgeValue: unknown;
  /** 当前是否可见 */
  private visibleValue = false;
  /** 是否已销毁 */
  private disposedValue = false;
  /** 变更版本号 */
  private versionValue = 0;
  /** 变更事件源 */
  private readonly changeEmitter = new SimpleEmitter<void>();
  /** 可见性事件源 */
  private readonly visibilityEmitter = new SimpleEmitter<boolean>();
  /** 销毁事件源 */
  private readonly disposeEmitter = new SimpleEmitter<void>();

  constructor(
    viewType: string,
    webview: IdeWebviewElement,
    private readonly onShow: (preserveFocus: boolean) => void,
    private readonly onDisposeCallback: () => void,
  ) {
    this.viewType = viewType;
    this.webview = webview;
    this.titleValue = viewType;
  }

  /** 官方顾客订阅的可见性事件 */
  readonly onDidChangeVisibility = this.visibilityEmitter.event;
  /** 官方顾客订阅的销毁事件 */
  readonly onDispose = this.disposeEmitter.event;

  /** 视图标题 */
  get title(): string {
    return this.titleValue;
  }

  /** 视图标题 */
  set title(value: string) {
    this.titleValue = value;
    this.notifyChange();
  }

  /** 视图描述 */
  get description(): string | undefined {
    return this.descriptionValue;
  }

  /** 视图描述 */
  set description(value: string | undefined) {
    this.descriptionValue = value;
    this.notifyChange();
  }

  /** 视图徽标 */
  get badge(): unknown {
    return this.badgeValue;
  }

  /** 视图徽标 */
  set badge(value: unknown) {
    this.badgeValue = value;
    this.notifyChange();
  }

  /** 当前是否可见 */
  get isVisible(): boolean {
    return this.visibleValue;
  }

  /** 订阅描述变更 */
  readonly subscribe = (listener: () => void): (() => void) => {
    return this.changeEmitter.event(listener).dispose;
  };

  /** 取变更版本号 */
  readonly getVersion = (): number => this.versionValue;

  /** 显示并聚焦视图 */
  show(preserveFocus?: boolean): void {
    this.onShow(preserveFocus === true);
    this.setVisible(true);
  }

  /** 更新可见性（状态变化时广播） */
  setVisible(visible: boolean): void {
    if (this.visibleValue === visible) {
      return;
    }
    this.visibleValue = visible;
    this.visibilityEmitter.fire(visible);
    this.notifyChange();
  }

  /** 销毁视图 */
  dispose(): void {
    if (this.disposedValue) {
      return;
    }
    this.disposedValue = true;
    this.disposeEmitter.fire();
    this.changeEmitter.clear();
    this.visibilityEmitter.clear();
    this.disposeEmitter.clear();
    this.onDisposeCallback();
  }

  /** 广播描述变更 */
  private notifyChange(): void {
    this.versionValue += 1;
    this.changeEmitter.fire();
  }
}
