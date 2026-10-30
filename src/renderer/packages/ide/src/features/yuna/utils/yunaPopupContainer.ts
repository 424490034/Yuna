// yuna 作用域根容器类名，面板与 IDE 弹层据此收敛挂载点
export const YUNA_SCOPE_CLASS_NAME = 'yuna-scope';

// 从触发节点向上查找最近的 yuna 作用域容器，找不到时回退 document.body
export function getYunaPopupContainer(triggerNode?: HTMLElement | null): HTMLElement {
	// 仅以触发节点的祖先链为准，避免跨面板误挂到其它作用域
	const scope = triggerNode?.closest<HTMLElement>(`.${YUNA_SCOPE_CLASS_NAME}`);
	return scope ?? document.body;
}
