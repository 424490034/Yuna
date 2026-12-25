// yuna 作用域根容器类名，面板与 IDE 弹层据此收敛挂载点
export const YUNA_SCOPE_CLASS_NAME = 'yuna-scope';

// IDE 窗口根容器 id（与入口 React 挂载节点一致，恒存在）
const ROOT_CONTAINER_ID = 'root';

// 弹层作用域宿主 id：挂在 #root 内，携带 .yuna-scope 与主题属性
const POPUP_HOST_ID = 'yuna-popup-host';

// 作用域样式表的主题令牌要求该 UI 风格标识（与组件作用域根一致）
const POPUP_UI_STYLE = 'mac-codex';

// 组件作用域同步的最新明暗方案（宿主惰性创建时取用；null 表示尚未同步）
let popupColorScheme: 'light' | 'dark' | null = null;

// 从触发节点向上查找最近的 yuna 作用域容器，找不到时回退 document.body
export function getYunaPopupContainer(triggerNode?: HTMLElement | null): HTMLElement {
	// 仅以触发节点的祖先链为准，避免跨面板误挂到其它作用域
	const scope = triggerNode?.closest<HTMLElement>(`.${YUNA_SCOPE_CLASS_NAME}`);
	return scope ?? document.body;
}

// 读取宿主根元素当前明暗方案（与组件作用域解析口径一致）
function readDocumentColorScheme(): 'light' | 'dark' {
	return document.documentElement.getAttribute('data-color-scheme') === 'dark' ? 'dark' : 'light';
}

// 把最新明暗方案写入宿主（令牌块选择器依赖 data-ui-style + data-color-scheme 两个属性）
function applyPopupHostTheme(host: HTMLElement): void {
	const scheme = popupColorScheme ?? readDocumentColorScheme();
	host.setAttribute('data-ui-style', POPUP_UI_STYLE);
	host.setAttribute('data-color-scheme', scheme);
}

// 同步弹层宿主的明暗方案：组件作用域变化时调用，已存在的宿主立即更新
export function syncYunaPopupHostTheme(colorScheme: 'light' | 'dark'): void {
	popupColorScheme = colorScheme;
	const host = document.getElementById(POPUP_HOST_ID);
	if (host) {
		applyPopupHostTheme(host);
	}
}

// 窗口根弹层容器（#root 内的 .yuna-scope 宿主节点）：
// 嵌入式窗口（终端/壁纸/Edge 侧栏）仅加载作用域化样式表，弹层若直接挂 #root 会落在
// .yuna-scope 之外导致全部 yuna 样式与 --void-* 令牌失效（表现为弹窗无样式、无法关闭）；
// 统一挂到带主题属性的宿主节点后，遮罩仍铺满窗口，且样式在两套宿主环境下均生效。
export function getYunaRootPopupContainer(): HTMLElement {
	const root = document.getElementById(ROOT_CONTAINER_ID);
	if (!root) {
		// info 入口保证 #root 先于任何弹层渲染存在；此处兜底仅为满足类型契约
		throw new Error(`[yuna-popup-container] 缺少窗口根容器 #${ROOT_CONTAINER_ID}`);
	}
	let host = document.getElementById(POPUP_HOST_ID);
	if (!host || host.parentElement !== root) {
		host = document.createElement('div');
		host.id = POPUP_HOST_ID;
		host.className = YUNA_SCOPE_CLASS_NAME;
		root.appendChild(host);
	}
	applyPopupHostTheme(host);
	return host;
}

// 仅供测试：重置模块级同步状态
export function resetYunaPopupHostForTests(): void {
	popupColorScheme = null;
}
