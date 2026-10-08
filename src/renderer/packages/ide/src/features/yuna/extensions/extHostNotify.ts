/**
 * extHostNotify — 通知扩展宿主与注册表比对（安装 / 同步 / 启停 / 卸载后免重载生效），
 * 并把「宿主加载进度」发布给 UI 订阅者。
 *
 * 走动态导入：宿主依赖图（@codingame 系列）体积大且需在首个编辑器前完成引导，
 * 不应并入面板或设置页的普通 chunk。
 *
 * 调用方可能位于 agent surface（入口按设计跳过宿主引导），此时比对内部会安全跳过；
 * 比对失败仅告警，不改变调用方的操作结果。
 */
import type { ExtRegisterProgress } from './extHostEntry';

/** 宿主加载进度监听者 */
type ExtRegisterProgressListener = (progress: ExtRegisterProgress) => void;

/** 宿主加载进度订阅者集合（面板与设置页订阅后渲染进度条） */
const registerProgressListeners = new Set<ExtRegisterProgressListener>();

/**
 * 订阅宿主加载进度（返回取消订阅函数）。
 *
 * 进度发生在渲染进程内的注册循环，无需经 IPC；同窗口订阅即可。
 */
export function subscribeExtRegisterProgress(listener: ExtRegisterProgressListener): () => void {
	registerProgressListeners.add(listener);
	return () => {
		registerProgressListeners.delete(listener);
	};
}

/**
 * 把注册进度分发给订阅者（单个订阅者异常不影响其余）。
 *
 * 由宿主运行时在注册循环逐条调用——引导（进入编辑器布局）与注册表比对两条路径共用，
 * UI 因此都能看到加载进度。
 */
export function emitExtRegisterProgress(progress: ExtRegisterProgress): void {
	for (const listener of registerProgressListeners) {
		try {
			listener(progress);
		} catch (error) {
			console.warn('[ext-host] 加载进度订阅者异常:', error);
		}
	}
}

/**
 * 判定当前窗口是否为承载扩展宿主的编辑器窗口。
 *
 * 编辑器布局窗口带 `surface=editor`；agent 主窗口（设置页所在）没有。
 */
export function isExtHostSurface(search: string): boolean {
	return new URLSearchParams(search).get('surface') === 'editor';
}

/**
 * 触发宿主与注册表比对（比对进度经 subscribeExtRegisterProgress 发布）。
 *
 * 非宿主窗口（agent 主窗口的设置页）**不得**触发：那会在这个窗口拖入完整的宿主初始化
 * （@codingame initialize + 全部 service override + 语言默认扩展装载），实测会把渲染线程
 * 长时间占死、界面卡住。新导入的扩展由编辑器窗口在进入布局时（startExtHostSession）分批加载。
 */
export function notifyExtHostRegistrySync(): void {
	void import('./extHostRuntime')
		.then((mod) => {
			const hostWindow = isExtHostSurface(window.location.search) || mod.isExtHostSessionStarted();
			if (!hostWindow) {
				return undefined;
			}
			return mod.syncExtHostWithRegistry();
		})
		.catch((error: unknown) => {
			console.warn('[ext-host] 宿主与注册表比对失败:', error);
		});
}
