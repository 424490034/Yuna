// info edgeViewRegistry：自有页面注册表（对齐 VS Code browserView 生命周期服务，零旧代码）
// info 定位：管理 Edge 浏览器所有 webview 视图（tabId→webContents）、audience 授权与共享态，
// info 并向组机制（edgeViewGroup）/ 服务层（edgePlaywrightService）广播视图生命周期事件。
// info 注册入口：渲染进程通过 edgeIpcBridge 的 edge:view-register 通道上报 tabId+webContentsId。

import { webContents, app, type WebContents } from 'electron';
import {
  EdgeSharingState,
  EdgeViewAudience,
  EdgeSharingStateSnapshot,
  EdgeViewTitleChangeEvent,
  EdgeViewNavigationEvent,
} from './types';

// info 视图注册元信息（渲染进程经 edge:view-register 上报）
export interface EdgeViewRegisterMeta {
  readonly tabId: string;
  readonly webContentsId: number;
  readonly title?: string;
  readonly url?: string;
}

// info 注册表对外可见的视图条目
export interface EdgeRegistryView {
  readonly tabId: string;
  readonly webContents: WebContents;
  readonly audiences: readonly EdgeViewAudience[];
}

// info 单条视图内部记录：含 webContents 与被授予的 audience 列表
interface EdgeRegistryEntry {
  webContents: WebContents;
  audiences: EdgeViewAudience[];
}

// info 事件监听别名
type CreateListener = (view: EdgeRegistryView) => void;
type DestroyListener = (tabId: string) => void;
type AudienceListener = (info: { readonly tabId: string; readonly audiences: readonly EdgeViewAudience[] }) => void;
type TitleListener = (info: { readonly tabId: string } & EdgeViewTitleChangeEvent) => void;
type UrlListener = (info: { readonly tabId: string } & EdgeViewNavigationEvent) => void;

// info 单个 webContents 上已挂接的事件监听引用（重新挂接前先解绑，避免重复广播与泄漏）
interface WiredHandlers {
  readonly onTitle: (event: Electron.Event, title: string) => void;
  readonly onNavigate: (event: Electron.Event, url: string) => void;
  readonly onNavigateInPage: (event: Electron.Event, url: string) => void;
}

// info 自有页面注册表：以 tabId 为键管理 Edge webview 视图
export class EdgeViewRegistry {
  private readonly entries = new Map<string, EdgeRegistryEntry>();
  private readonly createListeners = new Set<CreateListener>();
  private readonly destroyListeners = new Set<DestroyListener>();
  private readonly audienceListeners = new Set<AudienceListener>();
  private readonly titleListeners = new Set<TitleListener>();
  private readonly urlListeners = new Set<UrlListener>();
  // info 已挂接事件监听的 webContents（按 webContents.id 索引，解绑时取引用）
  private readonly wiredHandlersByContents = new Map<number, WiredHandlers>();
  private initialized = false;

  // info 绑定 app.web-contents-created，自动识别 Edge webview 视图（webview 类型 + 宿主为 Edge 窗口）
  initialize(): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;
    app.on('web-contents-created', (_event, contents) => {
      // info 仅识别 webview 类型的 webContents，其宿主渲染进程会在就绪后主动上报 tabId
      if (contents.getType() === 'webview') {
        contents.on('destroyed', () => {
          for (const [tabId] of this.entries) {
            if (this.entries.get(tabId)?.webContents.id === contents.id) {
              this.unregisterView(tabId);
            }
          }
        });
      }
    });
  }

  // info 渲染进程/C 桥经 channel 上报注册元信息后，据此建立或更新视图记录
  registerView(
    tabId: string,
    webContentsId: number,
    meta?: { readonly title?: string; readonly url?: string },
  ): void {
    const contents = webContents.fromId(webContentsId);
    if (!contents || contents.isDestroyed()) {
      return;
    }
    const existing = this.entries.get(tabId);
    if (existing) {
      // info 已存在则仅更新 webContents 与触发导航/标题变更
      if (existing.webContents !== contents) {
        // info 先解绑旧 webContents 上的监听，避免重建后重复广播标题/导航事件
        this.unwireWebContents(existing.webContents);
        existing.webContents = contents;
        this.wireWebContents(tabId, contents);
      }
      this.notifyLifecycleChanges(tabId, contents, meta);
      return;
    }
    this.entries.set(tabId, { webContents: contents, audiences: [] });
    this.wireWebContents(tabId, contents);
    this.notifyLifecycleChanges(tabId, contents, meta);
    for (const listener of Array.from(this.createListeners)) {
      listener({ tabId, webContents: contents, audiences: [] });
    }
  }

  // info 注销视图（webview 销毁或页面关闭），广播销毁事件
  unregisterView(tabId: string): void {
    const entry = this.entries.get(tabId);
    if (!entry) {
      return;
    }
    this.entries.delete(tabId);
    for (const listener of Array.from(this.destroyListeners)) {
      listener(tabId);
    }
  }

  // info 获取指定视图的 webContents
  getWebContents(tabId: string): WebContents | undefined {
    const entry = this.entries.get(tabId);
    if (!entry || entry.webContents.isDestroyed()) {
      return undefined;
    }
    return entry.webContents;
  }

  // info 获取全部视图快照
  getAllViews(): EdgeRegistryView[] {
    const views: EdgeRegistryView[] = [];
    for (const [tabId, entry] of this.entries) {
      if (entry.webContents.isDestroyed()) {
        continue;
      }
      views.push({ tabId, webContents: entry.webContents, audiences: entry.audiences });
    }
    return views;
  }

  // info 设置视图被授予的 audience 列表（整体替换，变化时广播）
  setAudiences(tabId: string, audiences: readonly EdgeViewAudience[]): void {
    const entry = this.entries.get(tabId);
    if (!entry) {
      return;
    }
    entry.audiences = Array.from(audiences);
    for (const listener of Array.from(this.audienceListeners)) {
      listener({ tabId, audiences: entry.audiences });
    }
  }

  // info 追加单个 audience（已存在则忽略）
  setAudience(tabId: string, audience: EdgeViewAudience): void {
    const entry = this.entries.get(tabId);
    if (!entry) {
      return;
    }
    if (entry.audiences.some((existing) => existing.type === audience.type && existing.sessionId === audience.sessionId)) {
      return;
    }
    entry.audiences.push(audience);
    for (const listener of Array.from(this.audienceListeners)) {
      listener({ tabId, audiences: entry.audiences });
    }
  }

  // info 查询视图共享态：有 audience 即已共享，否则未共享
  getSharingState(tabId: string): EdgeSharingStateSnapshot {
    const entry = this.entries.get(tabId);
    if (!entry) {
      return { state: EdgeSharingState.Unavailable, audiences: [] };
    }
    if (entry.audiences.length === 0) {
      return { state: EdgeSharingState.NotShared, audiences: [] };
    }
    return { state: EdgeSharingState.Shared, audiences: Array.from(entry.audiences) };
  }

  // info 视图创建事件
  onDidCreateView(listener: CreateListener): void {
    this.createListeners.add(listener);
  }

  // info 视图销毁事件
  onDidDestroyView(listener: DestroyListener): void {
    this.destroyListeners.add(listener);
  }

  // info audience 变更事件
  onDidChangeAudience(listener: AudienceListener): void {
    this.audienceListeners.add(listener);
  }

  // info 标题变更事件
  onDidChangeTitle(listener: TitleListener): void {
    this.titleListeners.add(listener);
  }

  // info URL/导航变更事件
  onDidChangeUrl(listener: UrlListener): void {
    this.urlListeners.add(listener);
  }

  // info 挂接 webContents 生命周期事件（标题/导航/销毁），保存监听引用供解绑
  private wireWebContents(tabId: string, contents: WebContents): void {
    // info 同一 webContents 已挂接过则跳过（幂等去重）
    if (this.wiredHandlersByContents.has(contents.id)) {
      return;
    }
    const onTitle = (_event: Electron.Event, title: string) => {
      for (const listener of Array.from(this.titleListeners)) {
        listener({ tabId, title });
      }
    };
    const onNavigate = (_event: Electron.Event, url: string) => {
      this.emitUrlChanged(tabId, url);
    };
    const onNavigateInPage = (_event: Electron.Event, url: string) => {
      this.emitUrlChanged(tabId, url);
    };
    contents.on('page-title-updated', onTitle);
    contents.on('did-navigate', onNavigate);
    contents.on('did-navigate-in-page', onNavigateInPage);
    this.wiredHandlersByContents.set(contents.id, { onTitle, onNavigate, onNavigateInPage });
  }

  // info 解绑 webContents 上已挂接的事件监听（视图重建/销毁时清理，避免重复广播与泄漏）
  private unwireWebContents(contents: WebContents): void {
    const handlers = this.wiredHandlersByContents.get(contents.id);
    if (!handlers) {
      return;
    }
    contents.removeListener('page-title-updated', handlers.onTitle);
    contents.removeListener('did-navigate', handlers.onNavigate);
    contents.removeListener('did-navigate-in-page', handlers.onNavigateInPage);
    this.wiredHandlersByContents.delete(contents.id);
  }

  private emitUrlChanged(tabId: string, url: string): void {
    const contents = this.entries.get(tabId)?.webContents;
    if (!contents || contents.isDestroyed()) {
      return;
    }
    for (const listener of Array.from(this.urlListeners)) {
      listener({ tabId, url, title: contents.getTitle() });
    }
  }

  private notifyLifecycleChanges(
    tabId: string,
    contents: WebContents,
    meta?: { readonly title?: string; readonly url?: string },
  ): void {
    if (meta?.title !== undefined) {
      for (const listener of Array.from(this.titleListeners)) {
        listener({ tabId, title: meta.title });
      }
    }
    if (meta?.url !== undefined) {
      this.emitUrlChanged(tabId, meta.url);
    }
  }

  // info 清空全部状态（回收释放用）
  dispose(): void {
    for (const contents of this.wiredHandlersByContents.keys()) {
      const contentsRef = webContents.fromId(contents);
      if (contentsRef && !contentsRef.isDestroyed()) {
        this.unwireWebContents(contentsRef);
      }
    }
    this.wiredHandlersByContents.clear();
    this.entries.clear();
    this.createListeners.clear();
    this.destroyListeners.clear();
    this.audienceListeners.clear();
    this.titleListeners.clear();
    this.urlListeners.clear();
  }
}

// info 全局单例（供 edgeIpcBridge 上报与组/服务层引用）
let registryInstance: EdgeViewRegistry | null = null;

// info 获取 EdgeViewRegistry 单例
export function getEdgeViewRegistry(): EdgeViewRegistry {
  if (!registryInstance) {
    registryInstance = new EdgeViewRegistry();
  }
  return registryInstance;
}

// info 重置单例（测试用）
export function resetEdgeViewRegistry(): void {
  if (registryInstance) {
    registryInstance.dispose();
  }
  registryInstance = null;
}