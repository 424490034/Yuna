/**
 * 扩展同步 CDP 调试钩子（仅开发环境）：把输出、视图、保存与 webview 服务收敛为可调用的测试面。
 * 页面内 Runtime.evaluate 只依赖 window.__yunaExtSyncDebug，避免裸模块名无法解析的问题。
 */

import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import { installIdeOutputService } from '../../../../../agent-chat/src/extensions/extOutputServiceOverride';
import { isOutputLogCaptureInstalled, registerBuiltinOutputChannels } from '../../../../../agent-chat/src/extensions/extOutputChannels';
import { createExtViewsServiceOverride, getIdeViewsService } from '../../../../../agent-chat/src/extensions/extViewsServiceOverride';
import {
  isIdeDocumentSaveWriterInstalled,
  notifyIdeDocumentSaved,
  runIdeWillSaveParticipants,
  subscribeIdeDocumentSaved,
} from '../../../../../agent-chat/src/extensions/extDocumentSaveBridge';
import { openIdeResource } from '../../../../../agent-chat/src/extensions/extEditorServiceBridge';
import { getIdeOutputLogStore } from '../../../../../agent-chat/src/utils/outputChannelRegistry';
import { webviewDebugApi } from './extSyncDebugHooksWebview';
import type {
  AppDebugApi,
  ExtSyncDebugHooks,
  ExtSyncDebugHostDeps,
  OutputDebugApi,
  OutputDebugEvent,
  SaveDebugApi,
  ViewDebugEvent,
  ViewsDebugApi,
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
/** 官方保存广播缓冲 */
const savedEvents: string[] = [];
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
  notifySavedForTest: async (path) => {
    const off = await subscribeIdeDocumentSaved((saved) => savedEvents.push(saved));
    try {
      await notifyIdeDocumentSaved(path);
    } finally {
      off();
    }
  },
  getSavedEvents: () => [...savedEvents],
};

/** 调试钩子实例（模块级单例） */
const hooks: ExtSyncDebugHooks = {
  app: appApi,
  output: outputApi,
  views: viewsApi,
  save: saveApi,
  webview: webviewDebugApi,
};

/** 安装调试钩子（仅开发环境；重复调用幂等，宿主能力按最新注入覆盖） */
export function installExtSyncDebugHooks(host?: ExtSyncDebugHostDeps): void {
  if (!import.meta.env.DEV) {
    return;
  }
  hostDeps = host ?? hostDeps;
  window.__yunaExtSyncDebug = hooks;
}
