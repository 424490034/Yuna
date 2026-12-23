/**
 * webview 服务覆盖测试：覆盖注入键、面板落点、视图挂点与显隐桥接。
 * iframe 实例以 mock 边界隔离，只测本仓编排逻辑。
 */

import type { WebviewInitInfo } from '@codingame/monaco-vscode-api/vscode/vs/workbench/contrib/webview/browser/webview';
import { createIdeWebviewElement } from '../../../../../../agent-chat/src/components/webview/webviewElement';
import type { IdeWebviewElement } from '../../../../../../agent-chat/src/components/webview/webviewElement';
import {
  createExtWebviewServiceOverride,
  disposeIdeWebviewPanel,
  getIdeWebviewPanelService,
  getIdeWebviewService,
  getIdeWebviewViewService,
  installIdeWebviewPanelOpener,
  registerIdeWebviewViewHost,
  resetExtWebviewServiceForTest,
} from '../../../../../../agent-chat/src/extensions/extWebviewServiceOverride';
import {
  notifyIdeViewVisibility,
  registerIdeViewHostHandlers,
  unregisterIdeViewHostHandlers,
} from '../../../../../../agent-chat/src/utils/ideViewHostBridge';

jest.mock('../../../../../../agent-chat/src/components/webview/webviewElement', () => ({
  createIdeWebviewElement: jest.fn(),
  installIdeWebviewResourceResolver: jest.fn(),
  resetIdeWebviewResourceResolver: jest.fn(),
}));

/** mock 实例工厂返回形状 */
interface MockWebview {
  /** 实例 id */
  id: string;
  /** 持久化状态 */
  state?: string;
  /** 是否已销毁 */
  disposed: boolean;
  /** 销毁事件订阅 */
  onDidDispose(listener: () => void): { dispose(): void };
  /** 焦点事件订阅 */
  onDidFocus(listener: () => void): { dispose(): void };
  /** 销毁 */
  dispose(): void;
}

/** 构造 mock webview */
function createMockWebview(): MockWebview {
  const disposeListeners = new Set<() => void>();
  const webview: MockWebview = {
    id: `webview-${Math.random().toString(16).slice(2)}`,
    disposed: false,
    onDidDispose: (listener) => {
      disposeListeners.add(listener);
      return { dispose: () => disposeListeners.delete(listener) };
    },
    onDidFocus: () => ({ dispose: () => undefined }),
    dispose: () => {
      if (webview.disposed) {
        return;
      }
      webview.disposed = true;
      for (const listener of [...disposeListeners]) {
        listener();
      }
    },
  };
  return webview;
}

/** 构造面板初始化信息 */
function makeInitInfo(viewType: string): WebviewInitInfo {
  return { providedViewType: viewType, title: 'Demo', options: {}, contentOptions: {}, extension: undefined };
}

/** 装配服务并返回面板服务 */
function setupOverride() {
  createExtWebviewServiceOverride();
  const panelService = getIdeWebviewPanelService();
  const viewService = getIdeWebviewViewService();
  expect(panelService).not.toBeNull();
  expect(viewService).not.toBeNull();
  return { panelService, viewService };
}

describe('extWebviewServiceOverride 注入面', () => {
  beforeEach(() => {
    resetExtWebviewServiceForTest();
    jest.mocked(createIdeWebviewElement).mockReset();
    jest.mocked(createIdeWebviewElement).mockImplementation(
      () => createMockWebview() as unknown as IdeWebviewElement,
    );
    unregisterIdeViewHostHandlers();
  });

  it('以官方服务标识串注入三个服务', () => {
    const override = createExtWebviewServiceOverride();
    expect(Object.keys(override).sort()).toEqual([
      'webviewEditorService',
      'webviewService',
      'webviewViewService',
    ]);
  });

  it('重复生成覆盖复用同一批实例', () => {
    const first = createExtWebviewServiceOverride();
    const second = createExtWebviewServiceOverride();
    expect(first.webviewService).toBe(second.webviewService);
    expect(first.webviewEditorService).toBe(second.webviewEditorService);
    expect(first.webviewViewService).toBe(second.webviewViewService);
  });

  it('webview 实例服务记录创建与销毁', () => {
    createExtWebviewServiceOverride();
    const service = getIdeWebviewService();
    expect(service).not.toBeNull();
    const element = service!.createWebviewElement(makeInitInfo('demo.panel'));
    expect([...service!.webviews]).toHaveLength(1);
    element.dispose();
    expect([...service!.webviews]).toHaveLength(0);
  });
});

describe('面板落点', () => {
  beforeEach(() => {
    resetExtWebviewServiceForTest();
    jest.mocked(createIdeWebviewElement).mockReset();
    jest.mocked(createIdeWebviewElement).mockImplementation(
      () => createMockWebview() as unknown as IdeWebviewElement,
    );
    unregisterIdeViewHostHandlers();
  });

  it('未注入宿主时不显示且只告警一次', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { panelService } = setupOverride();
    panelService!.openWebview(makeInitInfo('demo.panel'), 'demo.panel', 'Demo', undefined, undefined);
    panelService!.openWebview(makeInitInfo('demo.panel'), 'demo.panel', 'Demo', undefined, undefined);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('注入宿主后打开面板 tab', () => {
    const openPanelTab = jest.fn();
    const closePanelById = jest.fn();
    installIdeWebviewPanelOpener({ openPanelTab, closePanelById });
    const { panelService } = setupOverride();
    panelService!.openWebview(makeInitInfo('demo.panel'), 'demo.panel', 'Demo', 'icon', { preserveFocus: true });
    expect(openPanelTab).toHaveBeenCalledTimes(1);
    const request = openPanelTab.mock.calls[0][0] as { viewType: string; title: string; reveal: boolean };
    expect(request.viewType).toBe('demo.panel');
    expect(request.title).toBe('Demo');
    expect(request.reveal).toBe(false);
  });

  it('聚焦已存在面板时标记 reveal', () => {
    const openPanelTab = jest.fn();
    installIdeWebviewPanelOpener({ openPanelTab, closePanelById: jest.fn() });
    const { panelService } = setupOverride();
    const input = panelService!.openWebview(
      makeInitInfo('demo.panel'),
      'demo.panel',
      'Demo',
      undefined,
      undefined,
    );
    panelService!.revealWebview(input, undefined, true);
    const revealRequest = openPanelTab.mock.calls[1][0] as { reveal: boolean; preserveFocus: boolean };
    expect(revealRequest.reveal).toBe(true);
    expect(revealRequest.preserveFocus).toBe(true);
  });

  it('关闭面板时通知宿主关闭 tab', () => {
    const closePanelById = jest.fn();
    installIdeWebviewPanelOpener({ openPanelTab: jest.fn(), closePanelById });
    const { panelService } = setupOverride();
    const input = panelService!.openWebview(
      makeInitInfo('demo.panel'),
      'demo.panel',
      'Demo',
      undefined,
      undefined,
    );
    disposeIdeWebviewPanel(input.panelId);
    expect(closePanelById).toHaveBeenCalledWith(input.panelId);
  });

  it('webview 自行销毁时同步关闭 tab', () => {
    const closePanelById = jest.fn();
    installIdeWebviewPanelOpener({ openPanelTab: jest.fn(), closePanelById });
    const { panelService } = setupOverride();
    const input = panelService!.openWebview(
      makeInitInfo('demo.panel'),
      'demo.panel',
      'Demo',
      undefined,
      undefined,
    );
    input.webview.dispose();
    expect(closePanelById).toHaveBeenCalledWith(input.panelId);
  });
});

describe('视图落点', () => {
  beforeEach(() => {
    resetExtWebviewServiceForTest();
    jest.mocked(createIdeWebviewElement).mockReset();
    jest.mocked(createIdeWebviewElement).mockImplementation(
      () => createMockWebview() as unknown as IdeWebviewElement,
    );
    unregisterIdeViewHostHandlers();
  });

  it('注册解析器时挂载视图到容器并触发解析', () => {
    const unmount = jest.fn();
    const mountWebviewView = jest.fn(() => unmount);
    registerIdeWebviewViewHost({ mountWebviewView });
    const { viewService } = setupOverride();
    const resolve = jest.fn();
    const registration = viewService!.register('demo.view', { resolve });
    expect(mountWebviewView).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledTimes(1);
    registration.dispose();
    expect(unmount).toHaveBeenCalledTimes(1);
  });

  it('视图显隐桥变化同步到视图实例', () => {
    registerIdeViewHostHandlers({
      isViewVisible: () => false,
      focusView: jest.fn(),
      closeView: jest.fn(),
    });
    const { viewService } = setupOverride();
    viewService!.register('demo.view', { resolve: jest.fn() });
    const view = viewService!.getView('demo.view');
    expect(view?.isVisible).toBe(false);
    notifyIdeViewVisibility('demo.view', true);
    expect(view?.isVisible).toBe(true);
  });

  it('视图 show 转发宿主聚焦回调', () => {
    const focusView = jest.fn();
    registerIdeViewHostHandlers({ isViewVisible: () => false, focusView, closeView: jest.fn() });
    const { viewService } = setupOverride();
    viewService!.register('demo.view', { resolve: jest.fn() });
    viewService!.getView('demo.view')?.show(true);
    expect(focusView).toHaveBeenCalledWith('demo.view');
  });
});
