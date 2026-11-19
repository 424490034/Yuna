/**
 * webview 实例：以 iframe + sandbox + 文档注入承载扩展内容，提供双向消息与状态接口。
 * 对外形状覆盖官方 mainThread 调用面（setHtml/setOptions/postMessage/事件/资源根等）。
 */

import type {
  WebviewContentOptions,
  WebviewExtensionDescription,
  WebviewInitInfo,
  WebviewOptions,
} from '@codingame/monaco-vscode-api/vscode/vs/workbench/contrib/webview/browser/webview';
import { SimpleEmitter } from './emitter';
import { WEBVIEW_HOST_MESSAGE_KEY } from './webviewDocument';
import { createWebviewMessageHandler, currentParentOrigin, generateWebviewId } from './webviewMessaging';
import { renderWebviewDocument } from './webviewElementDocument';
import { getIdeWebviewResourceResolver, type IdeWebviewHandle } from './webviewElementTypes';

export {
  installIdeWebviewResourceResolver,
  resetIdeWebviewResourceResolver,
  type IdeWebviewResourceResolver,
} from './webviewElementTypes';

/** iframe webview 实例 */
export class IdeWebviewElement implements IdeWebviewHandle {
  /** 实例 id */
  readonly id: string;
  /** 扩展声明视图类型 */
  readonly providedViewType?: string;
  /** 实例来源标识 */
  readonly origin: string;
  /** iframe 元素 */
  readonly container: HTMLIFrameElement;
  /** 扩展描述 */
  extension: WebviewExtensionDescription | undefined;
  /** 面板选项 */
  private optionsValue: WebviewOptions;
  /** 内容选项 */
  private contentOptionsValue: WebviewContentOptions;
  /** 原始 HTML */
  private htmlValue = '';
  /** 文档标题 */
  private titleValue: string | undefined;
  /** 持久化状态（JSON 串） */
  private stateValue: string | undefined;
  /** 父窗口来源 */
  private readonly parentOrigin = currentParentOrigin();
  /** 已挂载目标窗口 */
  private mountedWindow: Window | null = null;
  /** 已挂载消息监听 */
  private mountedListener: ((event: MessageEvent) => void) | null = null;
  /** 是否已销毁 */
  private disposed = false;
  /** 是否已上报缺失 CSP */
  private missingCspReported = false;
  /** 事件源集合 */
  private readonly emitters = {
    focus: new SimpleEmitter<void>(),
    blur: new SimpleEmitter<void>(),
    dispose: new SimpleEmitter<void>(),
    message: new SimpleEmitter<{ message: unknown }>(),
    state: new SimpleEmitter<string | undefined>(),
    clickLink: new SimpleEmitter<string>(),
    missingCsp: new SimpleEmitter<WebviewExtensionDescription['id']>(),
  };

  /** 焦点事件 */
  readonly onDidFocus = this.emitters.focus.event;
  /** 失焦事件 */
  readonly onDidBlur = this.emitters.blur.event;
  /** 销毁事件 */
  readonly onDidDispose = this.emitters.dispose.event;
  /** 消息事件 */
  readonly onMessage = this.emitters.message.event;
  /** 状态变更事件 */
  readonly onDidUpdateState = this.emitters.state.event;
  /** 链接点击事件 */
  readonly onDidClickLink = this.emitters.clickLink.event;
  /** 缺失 CSP 事件 */
  readonly onMissingCsp = this.emitters.missingCsp.event;
  constructor(initInfo: WebviewInitInfo) {
    this.id = generateWebviewId('webview');
    this.providedViewType = initInfo.providedViewType;
    this.origin = initInfo.origin ?? this.id;
    this.optionsValue = initInfo.options;
    this.contentOptionsValue = initInfo.contentOptions;
    this.extension = initInfo.extension;
    this.titleValue = initInfo.title;
    this.container = document.createElement('iframe');
    this.container.className = 'ide-webview-iframe';
    this.container.setAttribute('allow', 'cross-origin-isolated; autoplay; clipboard-read; clipboard-write');
    this.container.title = initInfo.title ?? 'webview';
  }
  /** 面板选项 */
  get options(): WebviewOptions {
    return this.optionsValue;
  }

  /** 面板选项（overlay 形状兼容） */
  set options(value: WebviewOptions) {
    this.optionsValue = value;
  }

  /** 内容选项 */
  get contentOptions(): WebviewContentOptions {
    return this.contentOptionsValue;
  }

  /** 内容选项（变更后按新开关重建文档） */
  set contentOptions(value: WebviewContentOptions) {
    this.contentOptionsValue = value;
    this.renderDocument();
  }

  /** 本地资源根（并入内容选项） */
  set localResourcesRoot(resources: readonly { toString(): string }[]) {
    this.contentOptionsValue = { ...this.contentOptionsValue, localResourceRoots: resources as never };
  }

  /** 持久化状态 */
  get state(): string | undefined {
    return this.stateValue;
  }

  /** 持久化状态（挂载前设置时进入初始状态） */
  set state(value: string | undefined) {
    this.stateValue = value;
  }

  /** 当前是否聚焦 */
  get isFocused(): boolean {
    return typeof document !== 'undefined' && document.activeElement === this.container;
  }

  /** 挂载到父容器并渲染文档 */
  mountTo(parent: HTMLElement, targetWindow: Window): void {
    if (this.disposed) {
      return;
    }
    if (this.mountedWindow && this.mountedWindow !== targetWindow) {
      this.removeWindowListener();
    }
    this.mountedWindow = targetWindow;
    if (!this.mountedListener) {
      this.mountedListener = createWebviewMessageHandler({
        iframe: this.container,
        parentOrigin: this.parentOrigin,
        onMessage: (message) => this.emitters.message.fire({ message }),
        onState: (state) => {
          this.stateValue = state;
          this.emitters.state.fire(state);
        },
        onFocus: () => this.emitters.focus.fire(),
        onBlur: () => this.emitters.blur.fire(),
      });
      targetWindow.addEventListener('message', this.mountedListener);
    }
    if (this.container.parentElement !== parent) {
      parent.appendChild(this.container);
    }
    this.renderDocument();
  }

  /** 从 DOM 摘除并移除消息监听 */
  detach(): void {
    this.removeWindowListener();
    this.container.remove();
  }

  /** 销毁实例 */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.detach();
    this.emitters.dispose.fire();
    for (const emitter of Object.values(this.emitters)) {
      emitter.clear();
    }
  }

  /** 设置 HTML */
  setHtml(html: string): void {
    this.htmlValue = html;
    this.renderDocument();
  }

  /** 设置标题（同步 iframe 标题） */
  setTitle(title: string): void {
    this.titleValue = title;
    this.container.title = title;
  }

  /** 向 iframe 发送消息 */
  postMessage(message: unknown, transfer?: readonly ArrayBuffer[]): Promise<boolean> {
    const target = this.container.contentWindow;
    if (!target || this.disposed) {
      return Promise.resolve(false);
    }
    const envelope: Record<string, unknown> = { [WEBVIEW_HOST_MESSAGE_KEY]: true, message };
    try {
      if (transfer && transfer.length > 0) {
        target.postMessage(envelope, this.targetOrigin(), transfer as ArrayBuffer[]);
      } else {
        target.postMessage(envelope, this.targetOrigin());
      }
      return Promise.resolve(true);
    } catch {
      return Promise.resolve(false);
    }
  }

  /** 渲染文档并按需上报缺失 CSP */
  private renderDocument(): void {
    if (this.disposed) {
      return;
    }
    const declaredCsp = renderWebviewDocument({
      iframe: this.container,
      html: this.htmlValue,
      title: this.titleValue,
      contentOptions: this.contentOptionsValue,
      stateValue: this.stateValue,
      parentOrigin: this.parentOrigin,
      resourceResolver: getIdeWebviewResourceResolver(),
    });
    if (!declaredCsp && this.extension && !this.missingCspReported) {
      this.missingCspReported = true;
      this.emitters.missingCsp.fire(this.extension.id);
    }
  }

  /** 父窗口来源（为空时用通配） */
  private targetOrigin(): string {
    return this.parentOrigin && this.parentOrigin !== 'null' ? this.parentOrigin : '*';
  }

  /** 移除已挂载窗口的消息监听 */
  private removeWindowListener(): void {
    if (this.mountedWindow && this.mountedListener) {
      this.mountedWindow.removeEventListener('message', this.mountedListener);
    }
    this.mountedWindow = null;
    this.mountedListener = null;
  }
}

/** 创建 webview 实例 */
export function createIdeWebviewElement(initInfo: WebviewInitInfo): IdeWebviewElement {
  return new IdeWebviewElement(initInfo);
}
