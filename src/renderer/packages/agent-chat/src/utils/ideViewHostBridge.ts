/**
 * ideViewHostBridge：官方视图服务（IViewsService/IOutputService 等）与 IDE 视图宿主（底部面板/侧栏容器）之间的最小契约。
 * 视图服务只依赖本桥回调，不直接耦合业务组件；宿主在挂载/显隐变化时注册与上报，保证两侧解耦可测。
 */

/** 官方视图 id（与 IDE 底部面板/侧栏分区保持一致） */
export const IDE_VIEW_ID_OUTPUT = 'workbench.panel.output';
export const IDE_VIEW_ID_PROBLEMS = 'workbench.panel.markers';
export const IDE_VIEW_ID_TERMINAL = 'workbench.panel.terminal';
export const IDE_VIEW_ID_DEBUG = 'workbench.panel.debug';
export const IDE_VIEW_ID_EXPLORER = 'workbench.view.explorer';
export const IDE_VIEW_ID_EXTENSIONS = 'workbench.view.extensions';

/** 视图宿主回调集合（由 IDE 外壳注册；视图服务消费） */
export interface IdeViewHostHandlers {
	/** 查询视图当前是否可见 */
	isViewVisible(viewId: string): boolean;
	/** 聚焦/显示视图（不改变编辑器焦点语义由宿主决定） */
	focusView(viewId: string): void;
	/** 关闭/隐藏视图 */
	closeView(viewId: string): void;
}

/** 宿主回调单例（未注册时为 null） */
let hostHandlers: IdeViewHostHandlers | null = null;

/** 视图显隐监听集合 */
const visibilityListeners = new Set<(viewId: string, visible: boolean) => void>();

/** 视图聚焦请求监听集合（视图服务 → 宿主面板切 tab） */
const focusListeners = new Set<(viewId: string) => void>();

/** 待消费的聚焦请求（面板未挂载时先缓存，挂载后补切 tab） */
let pendingFocusViewId: string | null = null;

/** 注册视图宿主回调（幂等覆盖；外壳挂载时调用） */
export function registerIdeViewHostHandlers(handlers: IdeViewHostHandlers): void {
	hostHandlers = handlers;
}

/** 解除宿主回调注册（外壳卸载时调用） */
export function unregisterIdeViewHostHandlers(): void {
	hostHandlers = null;
}

/** 取宿主回调（未注册返回 null，视图服务据此降级为空操作） */
export function getIdeViewHostHandlers(): IdeViewHostHandlers | null {
	return hostHandlers;
}

/** 订阅视图显隐变化（返回解除订阅函数） */
export function onIdeViewVisibilityChanged(listener: (viewId: string, visible: boolean) => void): () => void {
	visibilityListeners.add(listener);
	return () => {
		visibilityListeners.delete(listener);
	};
}

/** 上报视图显隐变化（宿主面板显隐时调用；异常隔离，不影响显隐本身） */
export function notifyIdeViewVisibility(viewId: string, visible: boolean): void {
	for (const listener of visibilityListeners) {
		try {
			listener(viewId, visible);
		} catch {
			/* 单个监听异常不影响其他订阅者 */
		}
	}
}

/** 订阅视图聚焦请求（宿主面板切换对应 tab；返回解除订阅函数） */
export function onIdeViewFocusRequested(listener: (viewId: string) => void): () => void {
	focusListeners.add(listener);
	return () => {
		focusListeners.delete(listener);
	};
}

/** 请求聚焦视图（视图服务 showChannel/openView 时调用；异常隔离，未挂载时缓存） */
export function requestIdeViewFocus(viewId: string): void {
  pendingFocusViewId = viewId;
  for (const listener of focusListeners) {
    try {
      listener(viewId);
    } catch {
      /* 单个监听异常不影响其他订阅者 */
    }
  }
}

/** 消费待处理聚焦请求（面板挂载或已处理事件时调用） */
export function consumePendingIdeViewFocus(): string | null {
  const viewId = pendingFocusViewId;
  pendingFocusViewId = null;
  return viewId;
}
