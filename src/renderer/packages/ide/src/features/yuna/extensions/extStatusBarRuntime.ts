/**
 * extStatusBarRuntime — 扩展状态栏部件的挂载（P3-4 方案①）。
 *
 * 背景（读官方包源码确认，非推断）：
 * - 官方 `@codingame/monaco-vscode-api` **不含** `workbench/browser/parts/statusbar` 部件，
 *   `IStatusbarService` 在该包中只是 missing-service 桩，故 `createStatusBarItem` 无法可见；
 * - 状态栏部件本体由独立包 `@codingame/monaco-vscode-view-status-bar-service-override` 提供
 *   （`StatusbarService` + `MainStatusbarPart`），必须显式挂载该 override；
 * - 但官方包缺少 VS Code 的 workbench 创建流程（`Workbench.createPart`），
 *   `StatusbarService` 构造时虽创建 `MainStatusbarPart` 并注册到布局服务，却**不会**调用
 *   `part.create(container)`，因此主状态栏 DOM 需要在此显式补一次创建。
 *
 * 部件经 `IStatusbarService.getPart(container)` 取得：该接口声明返回 `IStatusbarEntryContainer`，
 * 但运行时是 `MainStatusbarPart`（`Part` 子类，带 `create` / `getContainer`），故按可创建形态窄化。
 *
 * 该部件为 VS Code 工作台原生状态栏（22px、`.monaco-workbench .part.statusbar`），
 * 挂载后 IDE 会多出一条官方状态栏——这是本方案被接受的视觉改动。
 */
import { getService } from '@codingame/monaco-vscode-api';
import { IStatusbarService } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/statusbar/browser/statusbar.service';

/**
 * 状态栏部件的「可创建」形态。
 * 官方接口只暴露条目容器能力，`create` / `getContainer` 来自其 `Part` 基类实现。
 */
interface MountableStatusbarPart {
	/** 已挂载的父容器（未 create 时为 undefined） */
	getContainer?(): HTMLElement | undefined;
	/** 创建部件 DOM（`Part.create(parent, options)`） */
	create?(parent: HTMLElement, options: object): void;
}

/**
 * 挂载官方状态栏部件到指定容器。
 *
 * 服务未就绪（宿主未引导）或部件不可用时返回 false 并记录，不抛错——
 * 状态栏只是扩展能力的呈现通道之一，缺失不应影响 IDE 可用性。
 */
export async function mountExtensionStatusBar(container: HTMLElement): Promise<boolean> {
	try {
		const statusbarService = await getService(IStatusbarService);
		const part = statusbarService.getPart(container) as unknown as MountableStatusbarPart | undefined;
		if (!part || typeof part.create !== 'function') {
			console.warn('[ext-host] 状态栏部件不可创建，跳过挂载');
			return false;
		}
		// info 已创建过（父容器非空）时不重复 create：Part.create 会重建 DOM 并重复绑定事件
		if (typeof part.getContainer === 'function' && part.getContainer()) {
			return true;
		}
		part.create(container, {});
		return true;
	} catch (error) {
		console.warn('[ext-host] 状态栏部件挂载失败:', error);
		return false;
	}
}
