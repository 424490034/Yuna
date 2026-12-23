// yuna 作用域根容器类名，面板与 IDE 弹层据此收敛挂载点
export const YUNA_SCOPE_CLASS_NAME = 'yuna-scope';

// IDE 窗口根容器 id（与入口 React 挂载节点一致，恒存在）
const ROOT_CONTAINER_ID = 'root';

// 从触发节点向上查找最近的 yuna 作用域容器，找不到时回退 document.body
export function getYunaPopupContainer(triggerNode?: HTMLElement | null): HTMLElement {
	// 仅以触发节点的祖先链为准，避免跨面板误挂到其它作用域
	const scope = triggerNode?.closest<HTMLElement>(`.${YUNA_SCOPE_CLASS_NAME}`);
	return scope ?? document.body;
}

// IDE 窗口根容器（#root）：弹层遮罩铺满整个窗口，不受调用方祖先 overflow/transform 裁剪；
// 与 EditorThemeModal 同一挂载约定（Modal/Dropdown 禁挂页面 body 与直接父节点）
export function getYunaRootPopupContainer(): HTMLElement {
	const root = document.getElementById(ROOT_CONTAINER_ID);
	if (!root) {
		// info 入口保证 #root 先于任何弹层渲染存在；此处兜底仅为满足类型契约
		throw new Error(`[yuna-popup-container] 缺少窗口根容器 #${ROOT_CONTAINER_ID}`);
	}
	return root;
}
