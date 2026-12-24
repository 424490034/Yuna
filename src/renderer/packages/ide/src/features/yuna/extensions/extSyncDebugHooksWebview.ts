/**
 * 扩展同步调试钩子的 webview 域实现（仅开发环境挂载）：
 * 面板与视图经真实 webview 服务创建，宿主 tab / 侧栏容器由 AppMainWorkspace 注入。
 */

import type { WebviewInitInfo } from '@codingame/monaco-vscode-api/vscode/vs/workbench/contrib/webview/browser/webview';
import {
  createExtWebviewServiceOverride,
  getIdeWebviewPanelService,
  getIdeWebviewRegistry,
  getIdeWebviewViewService,
  type IdeWebviewElement,
} from '../../../../../agent-chat/src/extensions/extWebviewServiceOverride';
import type { WebviewDebugApi } from './extSyncDebugHooks.types';

/** 面板消息缓冲（panelId → 上行消息） */
const panelMessages = new Map<string, unknown[]>();

/** 已挂载的测试视图句柄 */
const mountedViews = new Map<string, { dispose(): void }>();

/** 确保 webview 服务就绪（幂等） */
function ensureWebview(): void {
  if (!getIdeWebviewPanelService() || !getIdeWebviewViewService()) {
    createExtWebviewServiceOverride();
  }
}

/** webview 调试实现（本地测试入口，不参与生产链路） */
export const webviewDebugApi: WebviewDebugApi = {
  createPanelForTest: ({ viewType, title, html }) => {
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
