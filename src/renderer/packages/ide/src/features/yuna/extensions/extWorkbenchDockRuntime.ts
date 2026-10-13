/**
 * extWorkbenchDockRuntime — 扩展宿主 workbench 容器的停靠管理。
 *
 * 官方工作台部件（状态栏）挂在独立容器 `#yuna-ext-workbench` 上（extHostEntry 初始化时消费）。
 * 容器始终是 `document.body` 的直接子元素——与官方工作台一致，状态栏属**工作台级部件**，
 * 由工作台层级（而非某个面板内部）承载：位置固定在窗口底部通栏、层级高于各面板。
 *
 * 若把容器搬进编辑器面板内部，它会落入该面板的层叠上下文（面板祖先带 z-index）而被其它栏
 * 覆盖（运行态实测：命中测试落在左侧活动栏上，点击无法到达状态栏条目），同时被面板窄宽度
 * 挤压导致官方 `.right-items` 换行（官方 CSS `flex-wrap: wrap`）并被 22px 高度裁掉。
 *
 * 容器创建后默认隐藏（display:none）：只有编辑器主面板渲染停靠占位并调用 `dockExtWorkbench`
 * 才可见；离开编辑器布局（组件卸载/关闭窗口）时 `undockExtWorkbench` 把容器收回隐藏——
 * 扩展与插件的官方呈现随编辑器页面进退，不污染 agent 布局。
 */

/** 扩展宿主 workbench 容器 id（extHostEntry 初始化容器参数与官方部件挂载点共用） */
const EXT_WORKBENCH_CONTAINER_ID = 'yuna-ext-workbench';

/** 停靠时写入 :root 的底部让位变量名（.ref-body 以 padding-bottom 预留状态栏高度，防面板底部被遮挡） */
const STATUSBAR_INSET_BOTTOM_VAR = '--ref-statusbar-inset-bottom';

/** 状态栏容器高度（官方部件 22px） */
const STATUSBAR_HEIGHT_PX = 22;

/**
 * 取（必要时创建）扩展宿主 workbench 容器。
 * 容器挂在 document.body（工作台级），创建后由样式表默认隐藏；
 * 是否可见由 `dockExtWorkbench` / `undockExtWorkbench` 的 `is-docked` 类决定。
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

/**
 * 显示扩展宿主 workbench 容器（幂等；容器缺失时返回 false）。
 *
 * 容器必须保持为 document.body 直接子元素：仅在非直接子元素时搬回 body——
 * 避免落入面板层叠上下文被覆盖，同时搬移会打断官方部件内部状态（重建 DOM 绑定）。
 */
export function dockExtWorkbench(): boolean {
	const container = ensureExtWorkbenchContainer();
	if (!container) {
		return false;
	}
	if (container.parentElement !== document.body) {
		document.body.appendChild(container);
	}
	container.classList.add('is-docked');
	// info 停靠即让位：面板底部预留状态栏高度（官方工作台同语义），避免左栏/编辑器底部条目被遮挡
	document.documentElement.style.setProperty(STATUSBAR_INSET_BOTTOM_VAR, `${STATUSBAR_HEIGHT_PX}px`);
	return true;
}

/** 隐藏扩展宿主 workbench 容器（离开编辑器布局时调用；未创建时幂等返回） */
export function undockExtWorkbench(): void {
	const container = document.getElementById(EXT_WORKBENCH_CONTAINER_ID);
	if (!container) {
		return;
	}
	container.classList.remove('is-docked');
	document.documentElement.style.removeProperty(STATUSBAR_INSET_BOTTOM_VAR);
}
