/**
 * 扩展同步 CDP 调试钩子（仅开发环境）：把输出、视图、保存与 webview 服务收敛为可调用的测试面。
 * 页面内 Runtime.evaluate 只依赖 window.__yunaExtSyncDebug，避免裸模块名无法解析的问题。
 */

import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import type { WebviewInitInfo } from '@codingame/monaco-vscode-api/vscode/vs/workbench/contrib/webview/browser/webview';
import { installIdeOutputService } from './extOutputServiceOverride';
import { isOutputLogCaptureInstalled, registerBuiltinOutputChannels } from './extOutputChannels';
import { createExtViewsServiceOverride, getIdeViewsService } from './extViewsServiceOverride';
import { isIdeDocumentSaveWriterInstalled, runIdeWillSaveParticipants } from './extDocumentSaveBridge';
import { openIdeResource } from './extEditorServiceBridge';
import {
  createExtWebviewServiceOverride,
  getIdeWebviewPanelService,
  getIdeWebviewRegistry,
  getIdeWebviewViewService,
  type IdeWebviewElement,
} from './extWebviewServiceOverride';
import { getIdeOutputLogStore } from '../utils/outputChannelRegistry';
import type {
  AppDebugApi,
  ExtSyncDebugHooks,
  ExtSyncDebugHostDeps,
  OutputDebugApi,
  OutputDebugEvent,
  SaveDebugApi,
  ViewDebugEvent,
  ViewsDebugApi,
  WebviewDebugApi,
} from './extSyncDebugHooks.types';

export type {
  AppDebugApi,
  ExtSyncDebugHooks,
  ExtSyncDebugHostDeps,
  OutputDebugApi,
  SaveDebugApi,
  ViewsDebugApi,
  WebviewDebugApi,
} from './extSyncDebugHooks.types';

/** 输出事件缓冲 */
const outputEvents: OutputDebugEvent[] = [];
/** 输出事件是否已订阅 */
let outputCaptureInstalled = false;
/** 视图事件缓冲 */
const viewEvents: ViewDebugEvent[] = [];
/** 视图事件是否已订阅 */
let viewCaptureInstalled = false;
/** 面板消息缓冲 */
const panelMessages = new Map<string, unknown[]>();
/** 已挂载的测试视图句柄 */
const mountedViews = new Map<string, { dispose(): void }>();
/** 宿主能力注入（布局切换等） */
let hostDeps: ExtSyncDebugHostDeps = {};

/** 确保输出服务与内置通道就绪（幂等） */
function ensureOutput() {
  const service = installIdeOutputService();
  registerBuiltinOutputChannels();
  if (!outputCaptureInstalled) {
    outputCaptureInstalled = true;
    service.onDidSelectChannel((channel) => outputEvents.push({ kind: 'select', id: channel.id }));
    service.onDidChangeActiveOutputChannel((channel) =>
      outputEvents.push({ kind: 'active', id: channel ? channel.id : '' }),
    );
  }
  return service;
}

/** 确保视图服务与显隐事件订阅就绪（幂等） */
function ensureViews() {
  let service = getIdeViewsService();
  if (!service) {
    createExtViewsServiceOverride();
    service = getIdeViewsService();
  }
  if (!service) {
    throw new Error('视图服务未装配');
  }
  if (!viewCaptureInstalled) {
    viewCaptureInstalled = true;
    service.onDidChangeViewVisibility((event) => viewEvents.push({ id: event.id, visible: event.visible }));
  }
  return service;
}

/** 确保 webview 服务就绪（幂等） */
function ensureWebview(): void {
  if (!getIdeWebviewPanelService() || !getIdeWebviewViewService()) {
    createExtWebviewServiceOverride();
  }
}

/** 绝对路径转 file URL（Windows 盘符前补三斜杠） */
function toFileUrl(absPath: string): string {
  const normalized = absPath.replace(/\\/g, '/');
  return normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`;
}

/** 资源键归一（官方 URI 序列化口径，避免日志源与通道键不一致） */
function normalizeResourceKey(resourceKey: string): string {
  return URI.parse(resourceKey).toString();
}

/** 布局与工作区调试实现 */
const appApi: AppDebugApi = {
  ensureEditorLayout: () => {
    hostDeps.activateEditorLayout?.();
    return typeof hostDeps.activateEditorLayout === 'function';
  },
  getLayoutMode: () => hostDeps.getLayoutMode?.() ?? '',
  openWorkspace: async (path) => {
    if (!hostDeps.openWorkspaceByPath) {
      return false;
    }
    await hostDeps.openWorkspaceByPath(path);
    return true;
  },
  getWorkspaceRoot: () => hostDeps.getWorkspaceRoot?.() ?? '',
  setBottomPanelVisible: (visible) => hostDeps.setBottomPanelVisible?.(visible),
  getBottomPanelVisible: () => hostDeps.getBottomPanelVisible?.() ?? false,
};

/** 输出调试实现 */
const outputApi: OutputDebugApi = {
  getChannels: () =>
    ensureOutput()
      .getChannelDescriptors()
      .map((descriptor) => ({ id: descriptor.id, label: descriptor.label, log: descriptor.log })),
  getContent: (channelId) => ensureOutput().getChannel(channelId)?.getValue() ?? '',
  registerChannel: ({ id, label, log, resourceKey }) =>
    Boolean(
      ensureOutput().registerChannelDescriptor(
        resourceKey
          ? { id, label, log: log === true, source: { resource: URI.parse(normalizeResourceKey(resourceKey)) } }
          : { id, label, log: log === true },
      ),
    ),
  unregisterChannel: (channelId) => ensureOutput().unregisterChannel(channelId),
  append: (channelId, text) => ensureOutput().getChannel(channelId)?.append(text),
  appendLog: (resourceKey, text) => getIdeOutputLogStore().append(normalizeResourceKey(resourceKey), text),
  update: (channelId) => ensureOutput().getChannel(channelId)?.update(1),
  showChannel: async (channelId, preserveFocus) => ensureOutput().showChannel(channelId, preserveFocus),
  getActiveChannelId: () => ensureOutput().getActiveChannel()?.id ?? null,
  getLastRevealPreserveFocus: () => ensureOutput().getLastRevealPreserveFocus(),
  getEvents: () => [...outputEvents],
  isLogCaptureInstalled: () => isOutputLogCaptureInstalled(),
};

/** 视图调试实现 */
const viewsApi: ViewsDebugApi = {
  openView: async (viewId, focus) => {
    await ensureViews().openView(viewId, focus);
  },
  closeView: (viewId) => ensureViews().closeView(viewId),
  isViewVisible: (viewId) => ensureViews().isViewVisible(viewId),
  getVisibleViewIds: () => ensureViews().getVisibleViewIds(),
  getEvents: () => [...viewEvents],
};

/** 保存调试实现 */
const saveApi: SaveDebugApi = {
  isWriterInstalled: () => isIdeDocumentSaveWriterInstalled(),
  runWillSaveParticipants: (path) => runIdeWillSaveParticipants(path),
  openDocument: (path) => openIdeResource(toFileUrl(path)),
};

/** webview 调试实现 */
const webviewApi: WebviewDebugApi = {
  openPanelForTest: ({ viewType, title, html }) => {
    ensureWebview();
    const service = getIdeWebviewPanelService();
    if (!service) {
      throw new Error('webview 面板服务未装配');
    }
    const initInfo: WebviewInitInfo = {
      providedViewType: viewType,
      title,
      options: {},
      contentOptions: { allowScripts: true },
      extension: undefined,
    };
    const input = service.openWebview(initInfo, viewType, title, undefined, {});
    input.webview.setHtml(html);
    const bucket: unknown[] = [];
    panelMessages.set(input.panelId, bucket);
    input.webview.onMessage((event) => bucket.push(event.message));
    return { panelId: input.panelId, webviewId: input.webview.id };
  },
  sendPanelMessageForTest: (panelId, message) => {
    const entry = getIdeWebviewRegistry()?.get(panelId);
    return entry ? entry.webview.postMessage(message) : Promise.resolve(false);
  },
  closePanelForTest: (panelId) => {
    getIdeWebviewPanelService()?.disposePanel(panelId);
    panelMessages.delete(panelId);
  },
  getPanelState: () => {
    const entries = getIdeWebviewRegistry()?.list('panel') ?? [];
    return {
      panels: entries.map((entry) => ({
        panelId: entry.id,
        viewType: entry.viewType,
        title: entry.title,
        visible: entry.visible,
      })),
      count: entries.length,
    };
  },
  getPanelMessages: (panelId) => [...(panelMessages.get(panelId) ?? [])],
  mountViewForTest: ({ viewType, title, html }) => {
    ensureWebview();
    const service = getIdeWebviewViewService();
    if (!service) {
      throw new Error('webview 视图服务未装配');
    }
    mountedViews.get(viewType)?.dispose();
    const handle = service.register(viewType, {
      resolve: (view) => {
        const target = view as { title: string; webview: IdeWebviewElement };
        target.title = title;
        target.webview.contentOptions = { allowScripts: true };
        target.webview.setHtml(html);
      },
    });
    mountedViews.set(viewType, handle);
    const mounted = service.getView(viewType);
    return { viewType, title: mounted?.title ?? title, webviewId: mounted?.webview.id ?? '' };
  },
  unmountViewForTest: (viewType) => {
    mountedViews.get(viewType)?.dispose();
    mountedViews.delete(viewType);
  },
};

/** 调试钩子实例（模块级单例） */
const hooks: ExtSyncDebugHooks = { app: appApi, output: outputApi, views: viewsApi, save: saveApi, webview: webviewApi };

/** 安装调试钩子（仅开发环境；重复调用幂等，宿主能力按最新注入覆盖） */
export function installExtSyncDebugHooks(host?: ExtSyncDebugHostDeps): void {
  if (!import.meta.env.DEV) {
    return;
  }
  hostDeps = host ?? hostDeps;
  window.__yunaExtSyncDebug = hooks;
}
