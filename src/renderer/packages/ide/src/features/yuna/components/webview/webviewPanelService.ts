/**
 * webview 面板宿主服务：承接官方 IWebviewWorkbenchService 调用面，把面板落到 IDE 编辑器 tab 池。
 * 宿主能力（打开/关闭 tab）由集成阶段注入，未注入时面板仅登记不显示。
 */

import type { WebviewInitInfo } from '@codingame/monaco-vscode-api/vscode/vs/workbench/contrib/webview/browser/webview';
import type { IdeWebviewElement } from './webviewElement';
import { SimpleEmitter } from './emitter';
import { IdeWebviewPanelInput, generatePanelId } from './webviewPanelInput';
import type { IdeWebviewRegistry } from '../../utils/webviewRegistry';

/** 面板打开请求（宿主据此创建/聚焦编辑器 tab） */
export interface IdeWebviewPanelOpenRequest {
  /** 面板句柄 */
  panelId: string;
  /** 扩展声明视图类型 */
  viewType: string;
  /** 面板标题 */
  title: string;
  /** 图标路径（可选） */
  iconPath?: unknown;
  /** webview 实例 */
  webview: IdeWebviewElement;
  /** 是否聚焦已存在 tab */
  reveal: boolean;
  /** 是否保留焦点 */
  preserveFocus: boolean;
  /** 目标分组列（可选） */
  viewColumn?: number;
}

/** 面板宿主能力（集成阶段注入） */
export interface IdeWebviewPanelOpener {
  /** 打开/聚焦面板 tab */
  openPanelTab(request: IdeWebviewPanelOpenRequest): void;
  /** 按面板句柄关闭 tab（须可重复调用） */
  closePanelById(panelId: string): void;
}

/** 当前面板宿主（未注入时为 null） */
let panelOpener: IdeWebviewPanelOpener | null = null;

/** 是否已提示过缺失面板宿主 */
let missingOpenerWarned = false;

/** 安装/清除面板宿主能力 */
export function installIdeWebviewPanelOpener(opener: IdeWebviewPanelOpener | null): void {
  panelOpener = opener;
  missingOpenerWarned = false;
}

/** 面板服务实现（官方 IWebviewWorkbenchService 的最小真实面） */
export class IdeWebviewPanelService {
  /** 活动面板变更事件源 */
  private readonly activeEmitter = new SimpleEmitter<IdeWebviewPanelInput | undefined>();
  /** 官方顾客订阅的活动面板变更事件 */
  readonly onDidChangeActiveWebviewEditor = this.activeEmitter.event;
  /** 面板表（句柄 → 输入） */
  private readonly inputs = new Map<string, IdeWebviewPanelInput>();
  /** webview → 输入反查 */
  private readonly inputsByWebview = new Map<IdeWebviewElement, IdeWebviewPanelInput>();
  /** 已注册的水合解析器 */
  private readonly resolvers = new Set<{ resolveWebview(webview: unknown, token: unknown): Promise<void> }>();

  constructor(
    private readonly createWebview: (initInfo: WebviewInitInfo) => IdeWebviewElement,
    private readonly registry: IdeWebviewRegistry<IdeWebviewElement>,
  ) {}

  /** 创建面板并请求宿主打开 tab */
  openWebview(
    initInfo: WebviewInitInfo,
    viewType: string,
    title: string,
    iconPath: unknown,
    showOptions: { preserveFocus?: boolean; group?: unknown } | undefined,
  ): IdeWebviewPanelInput {
    const webview = this.createWebview(initInfo);
    const input = this.registerInput(webview, initInfo.providedViewType ?? viewType, title, iconPath);
    this.requestOpen(input, false, showOptions);
    return input;
  }

  /** 恢复已序列化面板（本轮不落持久化，行为与新建一致） */
  openRevivedWebview(options: {
    webviewInitInfo: WebviewInitInfo;
    viewType: string;
    title: string;
    iconPath?: unknown;
    state?: unknown;
    group?: number;
  }): IdeWebviewPanelInput {
    const webview = this.createWebview(options.webviewInitInfo);
    webview.state = typeof options.state === 'string' ? options.state : undefined;
    const viewType = options.webviewInitInfo.providedViewType ?? options.viewType;
    const input = this.registerInput(webview, viewType, options.title, options.iconPath);
    this.requestOpen(input, false, { group: options.group });
    return input;
  }

  /** 聚焦已存在面板（官方传入面板输入，兼容直接传 webview 实例） */
  revealWebview(target: IdeWebviewPanelInput | IdeWebviewElement, _group: unknown, preserveFocus: boolean): void {
    const input =
      target instanceof IdeWebviewPanelInput ? this.inputs.get(target.panelId) : this.inputsByWebview.get(target);
    if (input) {
      this.requestOpen(input, true, { preserveFocus });
    }
  }

  /** 注册水合解析器（面板序列化恢复用；本轮只保存句柄） */
  registerResolver(resolver: { resolveWebview(webview: unknown, token: unknown): Promise<void> }): {
    dispose(): void;
  } {
    this.resolvers.add(resolver);
    return {
      dispose: () => {
        this.resolvers.delete(resolver);
      },
    };
  }

  /** 是否跨窗口重载保留（本轮不做持久化） */
  shouldPersist(_input: unknown): boolean {
    return true;
  }

  /** 水合面板（本轮无待恢复项） */
  async resolveWebview(_webview: unknown, _token: unknown): Promise<void> {
    /* 本轮不做序列化恢复 */
  }

  /** 按句柄销毁面板（tab 被用户关闭时由宿主调用） */
  disposePanel(panelId: string): void {
    this.inputs.get(panelId)?.dispose();
  }

  /** 登记输入并挂接 webview 销毁事件 */
  private registerInput(
    webview: IdeWebviewElement,
    viewType: string,
    title: string,
    iconPath: unknown,
  ): IdeWebviewPanelInput {
    const input = new IdeWebviewPanelInput(generatePanelId(), viewType, webview, title, iconPath, () =>
      this.removeInput(input),
    );
    this.inputs.set(input.panelId, input);
    this.inputsByWebview.set(webview, input);
    this.registry.add({ id: input.panelId, kind: 'panel', viewType, title, webview, visible: true });
    webview.onDidDispose(() => {
      if (!input.isDisposed()) {
        input.dispose();
      }
    });
    return input;
  }

  /** 清理输入并通知宿主关闭 tab */
  private removeInput(input: IdeWebviewPanelInput): void {
    if (!this.inputs.has(input.panelId)) {
      return;
    }
    this.inputs.delete(input.panelId);
    this.inputsByWebview.delete(input.webview);
    this.registry.remove(input.panelId);
    panelOpener?.closePanelById(input.panelId);
  }

  /** 请求宿主打开/聚焦 tab（未安装宿主时只告警一次） */
  private requestOpen(
    input: IdeWebviewPanelInput,
    reveal: boolean,
    showOptions: { preserveFocus?: boolean; group?: unknown } | undefined,
  ): void {
    this.activeEmitter.fire(input);
    if (!panelOpener) {
      if (!missingOpenerWarned) {
        missingOpenerWarned = true;
        console.warn('[webview] 未安装面板宿主，webview 面板已注册但不显示');
      }
      return;
    }
    panelOpener.openPanelTab({
      panelId: input.panelId,
      viewType: input.viewType,
      title: input.getName(),
      iconPath: input.iconPath,
      webview: input.webview,
      reveal,
      preserveFocus: showOptions?.preserveFocus === true,
      viewColumn: typeof showOptions?.group === 'number' ? showOptions.group : undefined,
    });
  }
}

/** 面板服务单例 */
let panelServiceInstance: IdeWebviewPanelService | null = null;

/** 创建面板服务（幂等复用） */
export function createIdeWebviewPanelService(
  createWebview: (initInfo: WebviewInitInfo) => IdeWebviewElement,
  registry: IdeWebviewRegistry<IdeWebviewElement>,
): IdeWebviewPanelService {
  if (!panelServiceInstance) {
    panelServiceInstance = new IdeWebviewPanelService(createWebview, registry);
  }
  return panelServiceInstance;
}

/** 取面板服务实例 */
export function getIdeWebviewPanelService(): IdeWebviewPanelService | null {
  return panelServiceInstance;
}

/** 按句柄销毁面板（宿主 tab 关闭时调用） */
export function disposeIdeWebviewPanel(panelId: string): void {
  panelServiceInstance?.disposePanel(panelId);
}

/** 复位面板服务（测试场景） */
export function resetIdeWebviewPanelServiceForTest(): void {
  panelServiceInstance = null;
  panelOpener = null;
  missingOpenerWarned = false;
}
