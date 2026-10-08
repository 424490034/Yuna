/**
 * extWorkbenchDockRuntime — 扩展宿主 workbench 容器的停靠管理。
 *
 * 官方工作台部件（状态栏）挂在独立容器 `#yuna-ext-workbench` 上（extHostEntry 初始化时消费）。
 * 容器创建后默认隐藏（display:none）：只有编辑器主面板渲染停靠占位并调用 `dockExtWorkbench`
 * 才会进入编辑器中间列的 flex 布局；离开编辑器布局（组件卸载/关闭窗口）时 `undockExtWorkbench`
 * 把容器收回隐藏——扩展与插件的官方呈现随编辑器页面进退，不污染 agent 布局。
 */

/** 扩展宿主 workbench 容器 id（extHostEntry 初始化容器参数与官方部件挂载点共用） */
const EXT_WORKBENCH_CONTAINER_ID = 'yuna-ext-workbench';

/** 编辑器主面板渲染的停靠占位 id（display:contents，不占自身盒子） */
const DOCK_TARGET_ID = 'yuna-ext-workbench-dock';

/**
 * 取（必要时创建）扩展宿主 workbench 容器。
 * 容器挂在 document.body（初始化早于 React 渲染树），创建后由样式表默认隐藏；
 * 位置由 `dockExtWorkbench` 决定，本函数不负责定位。
 */
export function ensureExtWorkbenchContainer(): HTMLElement | undefined {
	if (typeof document === 'undefined') {
		return undefined;
	}
	const existing = document.getElementById(EXT_WORKBENCH_CONTAINER_ID);
	if (existing) {
		return existing;
	}
	const container = document.createElement('div');
	container.id = EXT_WORKBENCH_CONTAINER_ID;
	container.className = 'yuna-ext-workbench';
	document.body.appendChild(container);
	return container;
}

/** 把扩展宿主 workbench 容器停靠进编辑器中间列（幂等；占位缺失或容器缺失时返回 false） */
export function dockExtWorkbench(): boolean {
	const container = ensureExtWorkbenchContainer();
	const target = document.getElementById(DOCK_TARGET_ID);
	if (!container || !target) {
		return false;
	}
	// info 已在目标内时跳过搬移：appendChild 会打断官方部件内部状态（重建 DOM 绑定）
	if (container.parentElement !== target) {
		target.appendChild(container);
	}
	container.classList.add('is-docked');
	return true;
}

/** 把扩展宿主 workbench 容器收回隐藏（离开编辑器布局时调用；未创建/已收回时幂等返回） */
export function undockExtWorkbench(): void {
	const container = document.getElementById(EXT_WORKBENCH_CONTAINER_ID);
	if (!container) {
		return;
	}
	container.classList.remove('is-docked');
	container.parentElement?.removeChild(container);
}
