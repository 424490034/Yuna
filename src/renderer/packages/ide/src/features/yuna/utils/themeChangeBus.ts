/** 根节点主题属性变更订阅类型 */
type ThemeListener = () => void;

/** 关注的根节点属性：配色、界面风格、内联主题变量与主题类名 */
const THEME_ATTRIBUTE_FILTER = ['data-color-scheme', 'data-ui-style', 'style', 'class'];

/** 配色订阅者集合 */
const colorSchemeListeners = new Set<ThemeListener>();
/** 主题外观订阅者集合（配色/风格/内联变量/类名任一变化） */
const surfaceListeners = new Set<ThemeListener>();

/** 共享观察器单例：所有主题订阅共用，避免每个消费者各建一个 MutationObserver */
let observer: MutationObserver | null = null;
/** 最近一次通知的配色原始值，用于跳过同值重复写入 */
let lastScheme: string | null = null;
/** 最近一次通知的外观签名，用于跳过同值重复写入 */
let lastSurfaceSignature = '';

/** 读取根节点当前配色原始属性（无 DOM 环境返回 null） */
function readSchemeAttribute(): string | null {
	if (typeof document === 'undefined') {
		return null;
	}
	return document.documentElement.getAttribute('data-color-scheme');
}

/** 计算根节点外观签名（配色 + 界面风格 + 内联样式 + 类名） */
function readSurfaceSignature(): string {
	if (typeof document === 'undefined') {
		return '';
	}
	const root = document.documentElement;
	return [
		root.getAttribute('data-color-scheme') ?? '',
		root.getAttribute('data-ui-style') ?? '',
		root.getAttribute('style') ?? '',
		root.getAttribute('class') ?? '',
	].join('|');
}

/** 以快照方式通知订阅者，允许回调内部取消订阅而不影响本轮分发 */
function notify(listeners: Set<ThemeListener>): void {
	for (const listener of Array.from(listeners)) {
		// info 单个订阅者异常不得中断后续订阅者与后续批次（否则整类主题跟随永久失效）
		try {
			listener();
		} catch (error) {
			console.error('[themeChangeBus] listener failed', error);
		}
	}
}

/** 处理一次根节点属性变更批次，按订阅类别分发并去重 */
function handleMutations(records: MutationRecord[]): void {
	let colorChanged = false;
	let surfaceChanged = false;
	for (const record of records) {
		if (record.attributeName === 'data-color-scheme') {
			colorChanged = true;
			surfaceChanged = true;
		} else {
			surfaceChanged = true;
		}
	}

	if (colorChanged) {
		const nextScheme = readSchemeAttribute();
		if (nextScheme !== lastScheme) {
			lastScheme = nextScheme;
			notify(colorSchemeListeners);
		}
	}

	if (surfaceChanged) {
		const nextSignature = readSurfaceSignature();
		if (nextSignature !== lastSurfaceSignature) {
			lastSurfaceSignature = nextSignature;
			notify(surfaceListeners);
		}
	}
}

/** 懒创建共享观察器，并在建立时记录当前基线避免误报 */
function ensureObserver(): void {
	if (observer || typeof MutationObserver === 'undefined' || typeof document === 'undefined') {
		return;
	}
	lastScheme = readSchemeAttribute();
	lastSurfaceSignature = readSurfaceSignature();
	observer = new MutationObserver(handleMutations);
	observer.observe(document.documentElement, {
		attributes: true,
		attributeFilter: THEME_ATTRIBUTE_FILTER,
	});
}

/** 无订阅者时断开共享观察器，避免常驻监听泄漏 */
function releaseObserverIfIdle(): void {
	if (observer && colorSchemeListeners.size === 0 && surfaceListeners.size === 0) {
		observer.disconnect();
		observer = null;
	}
}

/** 订阅配色变化（仅 data-color-scheme 真实变化时通知） */
export function subscribeColorSchemeChange(listener: ThemeListener): () => void {
	colorSchemeListeners.add(listener);
	ensureObserver();
	return () => {
		colorSchemeListeners.delete(listener);
		releaseObserverIfIdle();
	};
}

/** 订阅主题外观变化（配色/界面风格/内联样式/类名任一变化时通知） */
export function subscribeThemeSurfaceChange(listener: ThemeListener): () => void {
	surfaceListeners.add(listener);
	ensureObserver();
	return () => {
		surfaceListeners.delete(listener);
		releaseObserverIfIdle();
	};
}
