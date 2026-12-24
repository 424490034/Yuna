import {
	applyAppearanceSettingsToDom,
	isSameAppearanceSettings,
	normalizeAppearanceSettings,
	type AppAppearanceSettings,
} from '../../../../../agent-chat/src/utils/appearanceSettings';
import {
	APP_UI_STYLE,
	normalizeColorMode,
	readPrefersDark,
	readStoredColorMode,
	resolveEffectiveScheme,
	writeStoredColorMode,
	type AppColorMode,
	type EffectiveColorScheme,
} from '../../../../../agent-chat/src/utils/colorMode';
import { readInitialWindowThemeSnapshot, readWindowThemeSearchString } from '../../../../../agent-chat/src/utils/initialWindowTheme';
import { hydrateLocalStore } from '../../../../../agent-chat/src/utils/localStore';

/** 主题引导可选参数 */
export interface ThemeBootstrapOptions {
	/** 日志前缀，用于区分调用的窗口入口 */
	logTag: string;
	/** 偏好存储水合的等待上限（毫秒），超时按配色模式回落 */
	hydrationBudgetMs?: number;
}

/** 主题引导结果 */
export interface ThemeBootstrapResult {
	/** 首帧是否命中 URL 主题快照 */
	hadUrlSnapshot: boolean;
}

/** 窗口当前生效的主题状态 */
export interface WindowThemeState {
	/** 配色模式（亮/暗/跟随系统） */
	colorMode: AppColorMode;
	/** 生效配色方案 */
	effectiveScheme: EffectiveColorScheme;
	/** 外观设置（配色预设/字体/字号等） */
	appearanceSettings: AppAppearanceSettings;
}

/** 偏好水合的默认等待上限（毫秒） */
const DEFAULT_HYDRATION_BUDGET_MS = 1_500;

/** 主进程主题变更广播通道（与 yunaAppWindow 的 YUNA_SHELL_THEME_CHANNEL 一致） */
const THEME_MODE_CHANNEL = 'yuna-shell:themeMode';

/** 当前生效主题（引导完成后由广播持续更新） */
let activeTheme: WindowThemeState | null = null;

/** 主题变更订阅者集合 */
const themeListeners = new Set<(state: WindowThemeState) => void>();

/** 广播监听是否已安装（每窗口一次） */
let themeBroadcastInstalled = false;

/** 派生当前平台标识（win32 / darwin / linux） */
export function resolvePlatformTag(): string {
	const userAgentData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
	const platformRaw = userAgentData?.platform ?? navigator.platform ?? navigator.userAgent;
	if (/win/i.test(platformRaw)) {
		return 'win32';
	}
	return /mac/i.test(platformRaw) ? 'darwin' : 'linux';
}

/** 写入平台标识属性，供样式按平台区分标题栏等外观 */
export function applyPlatformAttribute(): void {
	document.documentElement.setAttribute('data-platform', resolvePlatformTag());
}

/** 读取本窗口当前生效的主题（引导完成前为 null） */
export function readActiveWindowTheme(): WindowThemeState | null {
	return activeTheme;
}

/** 订阅主题变更（返回取消订阅函数；主题广播自身始终安装） */
export function subscribeWindowTheme(listener: (state: WindowThemeState) => void): () => void {
	themeListeners.add(listener);
	return () => {
		themeListeners.delete(listener);
	};
}

/** 给引导步骤加上限：超时 resolve undefined 并告警，异常照常抛出交给调用方降级 */
function raceStep<T>(step: Promise<T>, label: string, budgetMs: number, logTag: string): Promise<T | undefined> {
	return new Promise<T | undefined>((resolve, reject) => {
		const timer = window.setTimeout(() => {
			console.warn(`[${logTag}] ${label} 超过 ${budgetMs}ms 未完成，降级继续引导`);
			resolve(undefined);
		}, budgetMs);
		step.then(
			(value) => {
				window.clearTimeout(timer);
				resolve(value);
			},
			(err) => {
				window.clearTimeout(timer);
				reject(err);
			},
		);
	});
}

/**
 * 写入主题到 DOM 并通知订阅者。
 * @param state 主题状态
 * @param applyAppearance 是否应用外观设置（无快照时首帧只落配色方案，外观由设置加载链路负责）
 */
function commitTheme(state: WindowThemeState, applyAppearance = true): void {
	activeTheme = state;
	document.documentElement.setAttribute('data-ui-style', APP_UI_STYLE);
	document.documentElement.setAttribute('data-color-scheme', state.effectiveScheme);
	if (applyAppearance) {
		applyAppearanceSettingsToDom(state.appearanceSettings, state.effectiveScheme);
	}
	for (const listener of themeListeners) {
		try {
			listener(state);
		} catch {
			// info 单个订阅者异常不影响其他窗口内组件
		}
	}
}

/**
 * 合并主进程广播的 ui 外观补丁到当前主题。
 * @param payload 广播载荷（colorMode + ui 外观补丁）
 */
function applyThemeBroadcast(payload: unknown): void {
	if (!activeTheme || !payload || typeof payload !== 'object') {
		return;
	}
	const raw = payload as { colorMode?: unknown; ui?: unknown };
	const nextMode = normalizeColorMode(raw.colorMode ?? activeTheme.colorMode);
	const scheme = resolveEffectiveScheme(nextMode, readPrefersDark());
	const patch =
		raw.ui && typeof raw.ui === 'object' && !Array.isArray(raw.ui)
			? (raw.ui as Record<string, unknown>)
			: {};
	const merged = normalizeAppearanceSettings({ ...activeTheme.appearanceSettings, ...patch }, scheme);
	if (
		nextMode === activeTheme.colorMode &&
		isSameAppearanceSettings(merged, activeTheme.appearanceSettings, scheme)
	) {
		return;
	}
	// info 写入本地配色模式缓存，后续重载首帧与主进程保持一致
	writeStoredColorMode(nextMode);
	commitTheme({ colorMode: nextMode, effectiveScheme: scheme, appearanceSettings: merged });
}

/** 安装主进程主题广播监听（每窗口一次；无 electron 桥接时静默跳过） */
function installThemeBroadcast(): void {
	if (themeBroadcastInstalled) {
		return;
	}
	themeBroadcastInstalled = true;
	try {
		const bridge = (window as unknown as {
			electron?: { ipcRenderer?: { on?: (channel: string, cb: (payload: unknown) => void) => () => void } };
		}).electron;
		bridge?.ipcRenderer?.on?.(THEME_MODE_CHANNEL, (payload) => {
			applyThemeBroadcast(payload);
		});
	} catch {
		// info 订阅失败不影响首帧主题
	}
}

/**
 * 引导窗口主题：偏好水合 → 读取主题快照 → 写入根属性 → 应用外观设置。
 *
 * 首帧策略：URL 已携带主题快照时立即放行，后台水合完成后再校正一次；
 * 无快照时只做有限等待，避免首帧主题回落到系统色。
 * 引导结束后安装主进程主题广播，使本窗口跟随其他窗口的明暗/外观切换。
 */
export async function bootstrapWindowTheme(options: ThemeBootstrapOptions): Promise<ThemeBootstrapResult> {
	const budgetMs = options.hydrationBudgetMs ?? DEFAULT_HYDRATION_BUDGET_MS;
	const hydration = hydrateLocalStore();
	const themeSearch = readWindowThemeSearchString();
	const urlSnapshot = readInitialWindowThemeSnapshot(themeSearch, { prefersDark: readPrefersDark() });
	if (urlSnapshot) {
		// 后台水合失败不影响首帧，主题快照已由主进程注入
		void hydration.catch(() => undefined);
	} else {
		await raceStep(hydration, '偏好存储水合', budgetMs, options.logTag);
	}
	// 快照（URL 参数或水合后的偏好缓存）优先，回落配色模式 + 系统深浅色
	const initialSnapshot =
		urlSnapshot ?? readInitialWindowThemeSnapshot(themeSearch, { prefersDark: readPrefersDark() });
	const initialMode = initialSnapshot?.colorMode ?? readStoredColorMode();
	const initialScheme =
		initialSnapshot?.effectiveScheme ?? resolveEffectiveScheme(initialMode, readPrefersDark());
	commitTheme(
		{
			colorMode: initialMode,
			effectiveScheme: initialScheme,
			appearanceSettings:
				initialSnapshot?.appearanceSettings ??
				normalizeAppearanceSettings(undefined, initialScheme),
		},
		// info 有快照才应用外观设置；无快照时首帧只落配色方案（外观等设置加载后回填）
		Boolean(initialSnapshot),
	);
	if (!urlSnapshot) {
		// 后台水合完成后再校正一次主题（无 URL 快照时首帧只能用系统色兜底）
		void hydration
			.then(() => {
				const corrected = readInitialWindowThemeSnapshot(themeSearch, { prefersDark: readPrefersDark() });
				if (!corrected || !activeTheme) {
					return;
				}
				commitTheme({
					colorMode: corrected.colorMode,
					effectiveScheme: corrected.effectiveScheme,
					appearanceSettings: corrected.appearanceSettings,
				});
			})
			.catch(() => undefined);
	}
	installThemeBroadcast();
	return { hadUrlSnapshot: Boolean(urlSnapshot) };
}
