/**
 * 扩展 webview 服务覆盖：在服务集合冻结前替换官方缺失的 webview 三件套。
 *
 * 官方调用面（37.3.3）：
 * - mainThreadWebviewsViews 调 IWebviewViewService.register 接收扩展视图解析器；
 * - mainThreadWebviewPanels 调 IWebviewWorkbenchService.openWebview/revealWebview/registerResolver；
 * - mainThreadCodeInsets 调 IWebviewService.createWebviewElement(initInfo)。
 *
 * 本模块只负责装配：实例创建在 webviewElement，面板与视图落点分别在 webviewPanelService /
 * webviewViewService；宿主能力由集成阶段注入（面板 tab、侧栏容器）。
 */

import type { WebviewInitInfo } from '@codingame/monaco-vscode-api/vscode/vs/workbench/contrib/webview/browser/webview';
import { SimpleEmitter } from '../components/webview/emitter';
import {
  createIdeWebviewElement,
  installIdeWebviewResourceResolver,
  resetIdeWebviewResourceResolver,
  type IdeWebviewElement,
} from '../components/webview/webviewElement';
import {
  createIdeWebviewPanelService,
  disposeIdeWebviewPanel,
  getIdeWebviewPanelService,
  installIdeWebviewPanelOpener,
  resetIdeWebviewPanelServiceForTest,
  type IdeWebviewPanelService,
} from '../components/webview/webviewPanelService';
import {
  createIdeWebviewViewService,
  getIdeWebviewViewService,
  registerIdeWebviewViewHost,
  resetIdeWebviewViewServiceForTest,
  type IdeWebviewViewService,
} from '../components/webview/webviewViewService';
import { IdeWebviewRegistry } from '../utils/webviewRegistry';

export {
  installIdeWebviewPanelOpener,
  disposeIdeWebviewPanel,
  registerIdeWebviewViewHost,
  installIdeWebviewResourceResolver,
  getIdeWebviewPanelService,
  getIdeWebviewViewService,
};
export {
  createIdeWebviewPanelService,
  createIdeWebviewViewService,
  resetIdeWebviewPanelServiceForTest,
  resetIdeWebviewViewServiceForTest,
};
export type { IdeWebviewElement };

/** webview 实例服务（官方 IWebviewService 的最小真实面） */
class IdeWebviewService {
  /** 已创建实例集合 */
  private readonly instances = new Set<IdeWebviewElement>();
  /** 当前活动实例 */
  private activeElement: IdeWebviewElement | undefined;
  /** 活动实例变更事件源 */
  private readonly activeEmitter = new SimpleEmitter<IdeWebviewElement | undefined>();

  /** 官方顾客订阅的活动实例变更事件 */
  readonly onDidChangeActiveWebview = this.activeEmitter.event;

  /** 当前活动实例 */
  get activeWebview(): IdeWebviewElement | undefined {
    return this.activeElement;
  }

  /** 全部实例 */
  get webviews(): Iterable<IdeWebviewElement> {
    return this.instances;
  }

  /** 创建 iframe 承载实例 */
  createWebviewElement(initInfo: WebviewInitInfo): IdeWebviewElement {
    const element = createIdeWebviewElement(initInfo);
    this.instances.add(element);
    element.onDidDispose(() => {
      this.instances.delete(element);
      if (this.activeElement === element) {
        this.activeElement = undefined;
        this.activeEmitter.fire(undefined);
      }
    });
    element.onDidFocus(() => {
      if (this.activeElement !== element) {
        this.activeElement = element;
        this.activeEmitter.fire(element);
      }
    });
    return element;
  }

  /** 创建 overlay 实例（本实现与普通实例同口径） */
  createWebviewOverlay(initInfo: WebviewInitInfo): IdeWebviewElement {
    return this.createWebviewElement(initInfo);
  }
}

/** webview 实例服务单例 */
let webviewServiceInstance: IdeWebviewService | null = null;
/** 面板服务单例 */
let panelServiceInstance: IdeWebviewPanelService | null = null;
/** 视图服务单例 */
let viewServiceInstance: IdeWebviewViewService | null = null;
/** 实例注册表单例 */
let registryInstance: IdeWebviewRegistry<IdeWebviewElement> | null = null;

/**
 * 生成 webview 服务覆盖。
 *
 * 服务标识串取官方 createDecorator 字面串（webviewService / webviewEditorService /
 * webviewViewService），initialize overrides 以同名属性注入，服务集合内部按同串反查。
 */
export function createExtWebviewServiceOverride(): Record<string, unknown> {
  if (!webviewServiceInstance) {
    webviewServiceInstance = new IdeWebviewService();
    registryInstance = new IdeWebviewRegistry<IdeWebviewElement>();
    const createWebview = (initInfo: WebviewInitInfo): IdeWebviewElement =>
      webviewServiceInstance!.createWebviewElement(initInfo);
    panelServiceInstance = createIdeWebviewPanelService(createWebview, registryInstance);
    viewServiceInstance = createIdeWebviewViewService(createWebview, registryInstance);
  }
  return {
    webviewService: webviewServiceInstance,
    webviewEditorService: panelServiceInstance,
    webviewViewService: viewServiceInstance,
  };
}

/** 取 webview 实例服务 */
export function getIdeWebviewService(): IdeWebviewService | null {
  return webviewServiceInstance;
}

/** 取实例注册表 */
export function getIdeWebviewRegistry(): IdeWebviewRegistry<IdeWebviewElement> | null {
  return registryInstance;
}

/** 复位覆盖状态（测试与重载场景） */
export function resetExtWebviewServiceForTest(): void {
  resetIdeWebviewViewServiceForTest();
  resetIdeWebviewPanelServiceForTest();
  resetIdeWebviewResourceResolver();
  webviewServiceInstance = null;
  panelServiceInstance = null;
  viewServiceInstance = null;
  registryInstance = null;
}
