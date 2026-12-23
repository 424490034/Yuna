/**
 * webview 视图服务：承接官方 IWebviewViewService 调用面，把扩展视图挂进 IDE 侧栏容器。
 * 视图显隐/聚焦经 ideViewHostBridge 转发，容器挂点由集成阶段通过 registerIdeWebviewViewHost 注入。
 */

import type { WebviewInitInfo } from '@codingame/monaco-vscode-api/vscode/vs/workbench/contrib/webview/browser/webview';
import type { IdeWebviewElement } from './webviewElement';
import type { IdeWebviewRegistry } from '../../utils/webviewRegistry';
import { SimpleEmitter } from './emitter';
import { IdeWebviewView, type IdeWebviewViewDescriptor } from './webviewViewDescriptor';
import { getIdeViewHostHandlers, onIdeViewVisibilityChanged } from '../../utils/ideViewHostBridge';

export type { IdeWebviewViewDescriptor } from './webviewViewDescriptor';

/** 视图容器挂点（集成阶段注入） */
export interface IdeWebviewViewHostAdapter {
  /** 挂载视图，返回卸载函数 */
  mountWebviewView(descriptor: IdeWebviewViewDescriptor): () => void;
}

/** 扩展视图解析器（官方 mainThread 传入的形状） */
export interface IdeWebviewViewResolver {
  /** 解析视图内容 */
  resolve(webviewView: unknown, cancellation: unknown): Promise<void> | void;
}

/** IWebviewViewService 的实现 */
export class IdeWebviewViewService {
  /** 解析器表 */
  private readonly resolvers = new Map<string, IdeWebviewViewResolver>();
  /** 视图表 */
  private readonly views = new Map<string, IdeWebviewView>();
  /** 宿主挂载句柄 */
  private readonly mounts = new Map<string, () => void>();
  /** 可见性桥解除订阅 */
  private readonly visibilityOff = new Map<string, () => void>();
  /** 新解析器注册事件源 */
  private readonly resolverEmitter = new SimpleEmitter<{ viewType: string }>();
  /** 当前容器挂点 */
  private hostAdapter: IdeWebviewViewHostAdapter | null = null;

  /** 官方顾客订阅的新解析器事件 */
  readonly onNewResolverRegistered = this.resolverEmitter.event;

  constructor(
    private readonly createWebview: (initInfo: WebviewInitInfo) => IdeWebviewElement,
    private readonly registry: IdeWebviewRegistry<IdeWebviewElement>,
  ) {}

  /** 注册视图解析器并创建视图 */
  register(viewType: string, resolver: IdeWebviewViewResolver): { dispose(): void } {
    if (this.resolvers.has(viewType)) {
      throw new Error(`View provider for ${viewType} already registered`);
    }
    this.resolvers.set(viewType, resolver);
    this.resolverEmitter.fire({ viewType });
    const view = this.ensureView(viewType);
    this.mountView(view);
    void this.resolve(viewType, view, createCancellationToken())
      .then(() => {
        // 解析可能写入标题：重新挂载让宿主容器采用最新标题
        if (this.mounts.has(viewType)) {
          this.unmountView(viewType);
          this.mountView(view);
        }
      })
      .catch((error: unknown) => {
        console.warn(`[webview] 视图解析失败：${viewType}`, error);
      });
    return {
      dispose: () => {
        this.resolvers.delete(viewType);
        this.disposeView(viewType);
      },
    };
  }

  /** 解析指定视图（官方视图容器调用面） */
  async resolve(viewType: string, webviewView: unknown, cancellation: unknown): Promise<void> {
    const resolver = this.resolvers.get(viewType);
    if (resolver) {
      await resolver.resolve(webviewView, cancellation);
    }
  }

  /** 应用宿主挂点（重挂已存在视图） */
  applyHost(host: IdeWebviewViewHostAdapter | null): void {
    for (const viewType of [...this.mounts.keys()]) {
      this.unmountView(viewType);
    }
    this.hostAdapter = host;
    if (host) {
      for (const view of this.views.values()) {
        this.mountView(view);
      }
    }
  }

  /** 取视图实例 */
  getView(viewType: string): IdeWebviewViewDescriptor | undefined {
    return this.views.get(viewType);
  }

  /** 列出视图实例 */
  listViews(): IdeWebviewViewDescriptor[] {
    return [...this.views.values()];
  }

  /** 销毁全部视图（测试与重载场景） */
  disposeAll(): void {
    for (const viewType of [...this.views.keys()]) {
      this.disposeView(viewType);
    }
    this.applyHost(null);
  }

  /** 创建视图并接入可见性桥 */
  private ensureView(viewType: string): IdeWebviewView {
    const existing = this.views.get(viewType);
    if (existing) {
      return existing;
    }
    const webview = this.createWebview({
      providedViewType: viewType,
      title: viewType,
      options: {},
      contentOptions: {},
      extension: undefined,
    });
    const view = new IdeWebviewView(
      viewType,
      webview,
      () => getIdeViewHostHandlers()?.focusView(viewType),
      () => this.disposeView(viewType),
    );
    view.setVisible(getIdeViewHostHandlers()?.isViewVisible(viewType) ?? false);
    view.onDidChangeVisibility((visible) => this.registry.setVisible(viewType, visible));
    this.visibilityOff.set(
      viewType,
      onIdeViewVisibilityChanged((id, next) => {
        if (id === viewType) {
          view.setVisible(next);
        }
      }),
    );
    this.views.set(viewType, view);
    this.registry.add({ id: viewType, kind: 'view', viewType, title: viewType, webview, visible: view.isVisible });
    return view;
  }

  /** 挂载视图到宿主 */
  private mountView(view: IdeWebviewView): void {
    if (!this.hostAdapter || this.mounts.has(view.viewType)) {
      return;
    }
    this.mounts.set(view.viewType, this.hostAdapter.mountWebviewView(view));
  }

  /** 卸载视图挂点 */
  private unmountView(viewType: string): void {
    const unmount = this.mounts.get(viewType);
    if (unmount) {
      this.mounts.delete(viewType);
      unmount();
    }
  }

  /** 销毁视图并解除桥订阅 */
  private disposeView(viewType: string): void {
    const view = this.views.get(viewType);
    if (!view) {
      return;
    }
    this.views.delete(viewType);
    this.registry.remove(viewType);
    this.visibilityOff.get(viewType)?.();
    this.visibilityOff.delete(viewType);
    this.unmountView(viewType);
    view.dispose();
  }
}

/** 视图服务单例 */
let viewServiceInstance: IdeWebviewViewService | null = null;

/** 先于服务注册的容器挂点 */
let pendingViewHost: IdeWebviewViewHostAdapter | null = null;

/** 创建视图服务（幂等复用；服务晚于挂点创建时补挂） */
export function createIdeWebviewViewService(
  createWebview: (initInfo: WebviewInitInfo) => IdeWebviewElement,
  registry: IdeWebviewRegistry<IdeWebviewElement>,
): IdeWebviewViewService {
  if (!viewServiceInstance) {
    viewServiceInstance = new IdeWebviewViewService(createWebview, registry);
    if (pendingViewHost) {
      viewServiceInstance.applyHost(pendingViewHost);
    }
  }
  return viewServiceInstance;
}

/** 取视图服务实例 */
export function getIdeWebviewViewService(): IdeWebviewViewService | null {
  return viewServiceInstance;
}

/** 注册视图容器挂点（集成阶段调用；传入 null 解除） */
export function registerIdeWebviewViewHost(host: IdeWebviewViewHostAdapter | null): void {
  pendingViewHost = host;
  viewServiceInstance?.applyHost(host);
}

/** 复位视图服务（测试场景） */
export function resetIdeWebviewViewServiceForTest(): void {
  viewServiceInstance?.disposeAll();
  viewServiceInstance = null;
  pendingViewHost = null;
}

/** 生成永不过期的取消令牌（本轮不做视图取消） */
function createCancellationToken(): { isCancellationRequested: boolean; onCancellationRequested(): { dispose(): void } } {
  return {
    isCancellationRequested: false,
    onCancellationRequested: () => ({ dispose: () => undefined }),
  };
}
