/**
 * 扩展视图服务覆盖：以 IDE 视图宿主桥为回调来源，补齐官方 IViewsService 的真实实现。
 *
 * 官方语义锚点（37.3.3）：
 * - mainThreadOutputService 调 isViewVisible('workbench.panel.output') / closeView，
 *   并订阅 onDidChangeViewVisibility 同步输出面板显隐；
 * - mainThreadTreeViews 在 $open 时调 openView(treeViewId, focus)；
 * - 集成层 IViewsService 默认为 missing-stub（调用即抛错），须在服务集合冻结前替换。
 *
 * 宿主回调由 AppMainWorkspace 集成阶段注册（registerIdeViewHostHandlers）；
 * 本模块只依赖 ideViewHostBridge 契约，不直接耦合底部面板组件。
 * 服务标识串取官方 createDecorator 字面串（viewsService），
 * initialize overrides 以同名属性注入，服务集合内部按同串反查。
 */

import { Emitter, type Event } from '@codingame/monaco-vscode-api/vscode/vs/base/common/event';
import {
  getIdeViewHostHandlers,
  onIdeViewVisibilityChanged,
  registerIdeViewHostHandlers,
  unregisterIdeViewHostHandlers,
  type IdeViewHostHandlers,
} from '../utils/ideViewHostBridge';

/** 官方视图服务标识串（createDecorator('viewsService')） */
const VIEWS_SERVICE_OVERRIDE_KEY = 'viewsService';

/** 视图显隐事件载荷（与官方 onDidChangeViewVisibility 一致） */
export interface IdeViewVisibilityEvent {
  /** 视图 id */
  id: string;
  /** 是否可见 */
  visible: boolean;
}

/** 视图实例最小形状（官方 IView 的可辨识面；Wave2 注册真实实例） */
export interface IdeViewInstance {
  /** 视图 id */
  id: string;
}

/** 视图描述（Wave2 TreeView / webviewView 的落地注册点） */
export interface IdeViewDescriptor {
  /** 视图 id（官方 workbench.panel.* / workbench.view.* 语义） */
  id: string;
  /** 归属容器 id（可选，Wave2 容器挂载用） */
  container?: string;
  /** 视图标题（可选，宿主展示用） */
  title?: string;
  /** 已注册的视图实例（getViewWithId 返回；可选） */
  view?: IdeViewInstance;
}

/** 视图描述注册表（模块级单例，跨服务重启保留） */
const viewDescriptors = new Map<string, IdeViewDescriptor>();

/** 注册视图描述（同 id 覆盖；宿主实例化后调用） */
export function registerIdeViewDescriptor(descriptor: IdeViewDescriptor): void {
  viewDescriptors.set(descriptor.id, { ...descriptor });
}

/** 注销视图描述（视图销毁/扩展卸载时调用） */
export function unregisterIdeViewDescriptor(id: string): void {
  viewDescriptors.delete(id);
}

/** 清空视图描述注册表（测试与卸载场景） */
export function resetIdeViewDescriptors(): void {
  viewDescriptors.clear();
}

/**
 * 视图服务实现（仅覆盖 mainThread 实际调用面：显隐查询、打开、关闭、实例取用、显隐事件）。
 * 宿主未注册时以内部可见集合降级，保证扩展侧仍能获得一致的显隐语义。
 */
export class IdeViewsService {
  /** 视图显隐事件源 */
  private readonly visibilityEmitter = new Emitter<IdeViewVisibilityEvent>();

  /** 官方顾客订阅的显隐事件 */
  readonly onDidChangeViewVisibility: Event<IdeViewVisibilityEvent> = this.visibilityEmitter.event;

  /** 内部可见集合（宿主未注册时的降级来源，同时用于事件去重） */
  private readonly visibleViews = new Set<string>();

  /** 宿主显隐上报的解除订阅函数 */
  private readonly hostListenerDisposer: () => void;

  constructor() {
    // 宿主面板显隐上报进入服务：更新内部集合并按需广播事件
    this.hostListenerDisposer = onIdeViewVisibilityChanged((id, visible) => {
      this.applyVisibility(id, visible);
    });
  }

  /** 查询视图是否可见（宿主优先，未注册时读内部集合） */
  isViewVisible(id: string): boolean {
    const host = getIdeViewHostHandlers();
    if (host) {
      try {
        return host.isViewVisible(id);
      } catch {
        /* 宿主异常降级到内部集合 */
      }
    }
    return this.visibleViews.has(id);
  }

  /** 打开/显示视图（宿主 focusView 显示，记录可见并广播；focus 仅保留官方签名语义） */
  async openView<T extends IdeViewInstance>(id: string, _focus?: boolean): Promise<T | undefined> {
    this.applyVisibility(id, true);
    const host = getIdeViewHostHandlers();
    if (host) {
      try {
        // 宿主回调语义为「聚焦/显示视图」：无论 focus 取值都需让视图出现
        host.focusView(id);
      } catch {
        /* 宿主异常不阻断扩展侧打开链路 */
      }
    }
    return this.getViewWithId<T>(id);
  }

  /** 关闭/隐藏视图（广播不可见并通知宿主关闭） */
  closeView(id: string): void {
    this.applyVisibility(id, false);
    const host = getIdeViewHostHandlers();
    if (host) {
      try {
        host.closeView(id);
      } catch {
        /* 宿主异常不阻断扩展侧关闭链路 */
      }
    }
  }

  /** 当前可见视图 id 列表（宿主优先，未注册时读内部集合） */
  getVisibleViewIds(): string[] {
    return [...this.visibleViews];
  }

  /** 取已注册视图实例（未注册返回 undefined） */
  getViewWithId<T extends IdeViewInstance>(id: string): T | undefined {
    return viewDescriptors.get(id)?.view as T | undefined;
  }

  /** 取当前活动视图实例（本仓无活动视图语义，等同按 id 取用） */
  getActiveViewWithId<T extends IdeViewInstance>(id: string): T | undefined {
    return this.getViewWithId<T>(id);
  }

  /** 释放服务（解除宿主订阅与事件源，测试与热重载场景） */
  dispose(): void {
    this.hostListenerDisposer();
    this.visibilityEmitter.dispose();
  }

  /** 应用显隐变化：仅在状态变化时更新集合并广播（去重宿主与内部双写） */
  private applyVisibility(id: string, visible: boolean): void {
    if (this.visibleViews.has(id) === visible) {
      return;
    }
    if (visible) {
      this.visibleViews.add(id);
    } else {
      this.visibleViews.delete(id);
    }
    this.visibilityEmitter.fire({ id, visible });
  }
}

/** 服务单例（initialize 前装配，服务集合冻结后经官方定位取用） */
let viewsServiceInstance: IdeViewsService | null = null;

/** 生成视图服务的 initialize 覆盖：以官方服务标识注入同一服务实例 */
export function createExtViewsServiceOverride(): Record<string, unknown> {
  // 单例只建一次：事件源与宿主订阅必须跨消费者保持一致
  if (!viewsServiceInstance) {
    viewsServiceInstance = new IdeViewsService();
  }
  return {
    [VIEWS_SERVICE_OVERRIDE_KEY]: viewsServiceInstance,
  };
}

/** 取服务单例（集成阶段与测试使用；未装配返回 null） */
export function getIdeViewsService(): IdeViewsService | null {
  return viewsServiceInstance;
}

/** 安装/清除宿主回调（测试便捷入口；生产由 AppMainWorkspace 直接注册） */
export function installIdeViewHostHandlersForTest(handlers: IdeViewHostHandlers | null): void {
  if (handlers) {
    registerIdeViewHostHandlers(handlers);
    return;
  }
  unregisterIdeViewHostHandlers();
}

/** 复位服务单例与视图注册表（供测试隔离，生产不调用） */
export function resetExtViewsServiceForTest(): void {
  viewsServiceInstance?.dispose();
  viewsServiceInstance = null;
  viewDescriptors.clear();
  unregisterIdeViewHostHandlers();
}
