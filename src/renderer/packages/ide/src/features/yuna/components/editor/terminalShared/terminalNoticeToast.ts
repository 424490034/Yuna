const TOAST_CLASS = 'ref-uterm-notice-toast';
const HIDE_TIMER_KEY = '__yunaTerminalToastHideTimer';
const REMOVE_TIMER_KEY = '__yunaTerminalToastRemoveTimer';

type ToastElement = HTMLDivElement & {
	[HIDE_TIMER_KEY]?: number;
	[REMOVE_TIMER_KEY]?: number;
};

// 解析提示挂载容器：优先挂 #root，避免作为 body 直子节点时被全局 `body > div`
// 全屏规则（height:100vh / width:100vw）命中并撑满；无 #root 时回落 body
function resolveNoticeContainer(): HTMLElement {
	return document.getElementById('root') ?? document.body;
}

export function showTerminalCopiedNotice(message: string, durationMs = 1000): void {
	if (typeof document === 'undefined') {
		return;
	}
	let el = document.querySelector<ToastElement>(`.${TOAST_CLASS}`);
	if (!el) {
		el = document.createElement('div') as ToastElement;
		el.className = TOAST_CLASS;
		el.setAttribute('role', 'status');
		resolveNoticeContainer().appendChild(el);
	}
	if (el[HIDE_TIMER_KEY] !== undefined) {
		window.clearTimeout(el[HIDE_TIMER_KEY]);
	}
	if (el[REMOVE_TIMER_KEY] !== undefined) {
		window.clearTimeout(el[REMOVE_TIMER_KEY]);
	}
	el.textContent = message;
	requestAnimationFrame(() => {
		el.classList.add('is-visible');
	});
	el[HIDE_TIMER_KEY] = window.setTimeout(() => {
		el.classList.remove('is-visible');
		el[REMOVE_TIMER_KEY] = window.setTimeout(() => el.remove(), 320);
	}, durationMs);
}
