import { hydrateLocalStore, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';
import { debugLog } from '../../../../../../agent-chat/src/utils/debugLog';
import type { Dispatch, SetStateAction } from 'react';
import { hideBootSplash } from '../../utils/bootSplash';
import { normalizeAppearanceSettings, appearanceToUiPatch, type AppAppearanceSettings } from '../../../../../../agent-chat/src/utils/appearanceSettings';
import { readInitialWindowThemeSnapshot, readWindowThemeSearchString } from '../../../../../../agent-chat/src/utils/initialWindowTheme';
import {
	readBootAnimPreference,
	writeBootAnimPreference,
	type BootAnimPreference,
} from '../../../../../../agent-chat/src/utils/bootAnimRunner';
import {
	readPrefersDark,
	readStoredColorMode,
	resolveEffectiveScheme,
	writeStoredColorMode,
	type AppColorMode,
} from '../../../../../../agent-chat/src/utils/colorMode';
import { normalizeLocale, type AppLocale, type TFunction } from '../../../../../../agent-chat/src/i18n';
import type { LoadedSettingsSnapshot } from '../../../../../../agent-chat/src/hooks/useSettings';
import type { McpServerConfig, McpServerStatus } from '../../../../../../agent-chat/src/types/mcpTypes';
import {
	clampSidebarLayout,
	readSidebarLayout,
	readStoredShellLayoutModeFromKey,
	syncDesktopShellLayoutMode,
	syncDesktopSidebarLayout,
	writeStoredShellLayoutMode,
	type ShellLayoutMode,
} from '../../../../../../agent-chat/src/components/shell/shellLayoutStorage';
import {
	normalizeStartupWindowPreference,
	readStartupWindowPreference,
} from '../../../../../../agent-chat/src/utils/preferencesSettings';

type SettingsGetPayload = LoadedSettingsSnapshot & {
	language?: string;
	ui?: {
		sidebarLayout?: { left?: unknown; right?: unknown };
		colorMode?: string;
		fontPreset?: unknown;
		uiFontPreset?: unknown;
		codeFontPreset?: unknown;
		themePresetId?: unknown;
		accentColor?: unknown;
		backgroundColor?: unknown;
		foregroundColor?: unknown;
		translucentSidebar?: unknown;
		contrast?: unknown;
		usePointerCursors?: unknown;
		uiFontSize?: unknown;
		codeFontSize?: unknown;
		layoutMode?: string;
		bootAnimation?: { disabled?: unknown; animId?: unknown; mode?: unknown };
	};
	preferences?: {
		startupWindow?: unknown;
	};
};

export type DesktopShellInitContext = {
	shell: NonNullable<Window['yunaShell']>;
	t: TFunction;
	layoutPinnedBySurface: boolean;
	shellLayoutStorageKey: string;
	sidebarLayoutStorageKey: string;
	refreshThreads: () => Promise<string | null>;
	refreshGit: () => void | Promise<void>;
	setLocale: (locale: AppLocale) => void;
	setIpcOk: (message: string) => void;
	setWorkspace: (root: string | null) => void;
	setHomePath: (home: string) => void;
	setRailWidths: (next: { left: number; right: number }) => void;
	setLayoutMode: (mode: ShellLayoutMode) => void;
	applyLoadedSettings: (st: LoadedSettingsSnapshot | undefined) => void;
	setColorMode: (m: AppColorMode) => void;
	setAppearanceSettings: Dispatch<SetStateAction<AppAppearanceSettings>>;
	setMcpServers: (list: McpServerConfig[]) => void;
	setMcpStatuses: (list: McpServerStatus[]) => void;
};

/**
 * 桌面壳首启：并行 IPC 拉 workspace/settings/threads，应用侧栏与布局、设置、主题，并延迟拉 MCP。
 * 从 App 拆出以便维护与单测（逻辑与原先 useEffect 内联一致）。
 */
export async function runDesktopShellInit(ctx: DesktopShellInitContext): Promise<void> {
	const {
		shell,
		t,
		layoutPinnedBySurface,
		shellLayoutStorageKey,
		sidebarLayoutStorageKey,
		refreshThreads,
		refreshGit,
		setLocale,
		setIpcOk,
		setWorkspace,
		setHomePath,
		setRailWidths,
		setLayoutMode,
		applyLoadedSettings,
		setColorMode,
		setAppearanceSettings,
		setMcpServers,
		setMcpStatuses,
	} = ctx;

	try {
	const _t0 = performance.now();
	const _lap = (label: string) => debugLog(`[renderer-init] ${label}: +${Math.round(performance.now() - _t0)}ms`);

	const isBlankWindow =
		typeof window !== 'undefined' &&
		(window.location.search.includes('blank=1') || window.location.hash.includes('blank'));

	const [p, w, paths, st] = await Promise.all([
		shell.invoke('yuna-shell:ping') as Promise<{ ok: boolean; message: string }>,
		isBlankWindow
			? Promise.resolve({ root: null } as { root: string | null })
			: (shell.invoke('workspace:get') as Promise<{ root: string | null }>),
		shell.invoke('app:getPaths') as Promise<{ home?: string }>,
		shell.invoke('settings:get') as Promise<SettingsGetPayload>,
		// info 布局偏好先水合，避免 system 首次读取到空缓存回落 agent
		hydrateLocalStore(),
	]);
	_lap('batch1 (ping/workspace/paths/settings)');
	setIpcOk(p.ok ? t('app.ipcReady', { message: p.message }) : t('app.ipcError'));
	// info Dock 拖放打开：URL 携带 projectPath 时优先挂载该目录（校验失败回落持久化工作区）
	// info 新 editor 窗口承载项目：blank 窗口带 projectPath 同样走 openPath（主进程窗口级注册）
	let initialRoot = w.root;
	const initialProjectPath = (() => {
		try {
			return new URLSearchParams(window.location.search).get('projectPath') || null;
		} catch {
			return null;
		}
	})();
	if (initialProjectPath) {
		try {
			const openRes = (await shell.invoke('workspace:openPath', initialProjectPath)) as {
				ok: boolean;
				path?: string;
			};
			if (openRes?.ok && openRes.path) {
				initialRoot = openRes.path;
			}
		} catch {
			// info 挂载请求异常回落持久化工作区，不阻断首启初始化
		}
	}
	// info 非 blank 窗口读取持久化工作区；blank 窗口仅在携带项目种子时设置（其余保持欢迎页）
	if (!isBlankWindow || initialProjectPath) {
		setWorkspace(initialRoot);
	}
	if (paths.home) {
		setHomePath(paths.home);
	}

	setLocale(normalizeLocale(st.language));
	const sl = st.ui?.sidebarLayout;
	const left = typeof sl?.left === 'number' && Number.isFinite(sl.left) ? sl.left : null;
	const right = typeof sl?.right === 'number' && Number.isFinite(sl.right) ? sl.right : null;
	if (left !== null && right !== null) {
		const rw = clampSidebarLayout(left, right);
		setRailWidths(rw);
		try {
			writeLocal(sidebarLayoutStorageKey, JSON.stringify(rw));
		} catch {
			/* ignore */
		}
	} else {
		const s0 = readSidebarLayout(sidebarLayoutStorageKey);
		syncDesktopSidebarLayout(shell, clampSidebarLayout(s0.left, s0.right));
	}
	if (!layoutPinnedBySurface) {
		// info 默认启动窗口偏好：首帧同口径（localStore）显式偏好优先；
		// info 首帧未定（system/缓存缺失）且设置存储有显式偏好时采用服务端值，避免缓存缺失丢偏好；
		// info 均未定则跟随上次布局（读本地布局记录，无记录回落 agent）
		const lsPref = normalizeStartupWindowPreference(readStartupWindowPreference());
		const serverPref = normalizeStartupWindowPreference(st.preferences?.startupWindow);
		const effectivePref = lsPref !== 'system' ? lsPref : serverPref;
		const nextMode: ShellLayoutMode =
			effectivePref === 'system' ? readStoredShellLayoutModeFromKey(shellLayoutStorageKey) : effectivePref;
		setLayoutMode(nextMode);
		writeStoredShellLayoutMode(nextMode, shellLayoutStorageKey);
		syncDesktopShellLayoutMode(shell, nextMode);
	}
	applyLoadedSettings(st);
	const cmRaw = st.ui?.colorMode;
	const nextColorMode: AppColorMode =
		cmRaw === 'light' || cmRaw === 'dark' || cmRaw === 'system' ? cmRaw : readStoredColorMode();
	setColorMode(nextColorMode);
	writeStoredColorMode(nextColorMode);
	const appearanceScheme = resolveEffectiveScheme(nextColorMode, readPrefersDark());
	// info electron-store 外观域缺失时（历史数据丢失），用第一帧本地快照兜底，
	// 避免 settings:get 返回的空外观被 normalize 成默认值覆盖用户已配置的主题
	const snapshotAppearance =
		st.ui?.themePresetId == null
			? readInitialWindowThemeSnapshot(readWindowThemeSearchString())?.appearanceSettings
			: null;
	if (snapshotAppearance) {
		setAppearanceSettings(snapshotAppearance);
		// info 自愈回写 electron-store，后续启动直接命中存储不再走兜底分支
		void shell.invoke('settings:set', {
			ui: appearanceToUiPatch(snapshotAppearance, nextColorMode),
		});
	} else {
		setAppearanceSettings(normalizeAppearanceSettings(st.ui, appearanceScheme));
	}
	// info 开机动画偏好回填：electron-store ui.bootAnimation 为源，覆盖本地启动快照（localStorage）；
	// info 存储无值时保留本地缓存（新窗口/清存储场景不覆盖用户在面板的已存选择）
	const storedBootAnim = st.ui?.bootAnimation;
	if (storedBootAnim && typeof storedBootAnim === 'object') {
		/** 落盘对象形状（含视频动画扩展字段） */
		const stored = storedBootAnim as {
			disabled?: unknown;
			animId?: unknown;
			mode?: unknown;
			clipId?: unknown;
			fitMode?: unknown;
		};
		const local = readBootAnimPreference();
		const merged: BootAnimPreference = {
			disabled: stored.disabled === true,
			animId: typeof stored.animId === 'string' && stored.animId ? stored.animId : local.animId,
			mode: stored.mode === 'full' ? 'full' : 'simple',
			clipId: typeof stored.clipId === 'string' && stored.clipId ? stored.clipId : local.clipId,
			fitMode: stored.fitMode === 'contain' ? 'contain' : 'cover',
		};
		writeBootAnimPreference(merged);
	}
	_lap('settings state applied');

	hideBootSplash();

	/** 空闲期执行非关键水合，避免线程/Git/MCP 拉取阻塞首帧交互 */
	const deferNonCritical = (fn: () => void) => {
		if (typeof requestIdleCallback === 'function') {
			requestIdleCallback(() => fn(), { timeout: 4000 });
		} else {
			window.setTimeout(fn, 0);
		}
	};
	deferNonCritical(() => {
		void (async () => {
			// info 线程列表属于非关键水合：失败不影响壳可用
			try {
				await refreshThreads();
			} catch (err) {
				console.warn('[renderer-init] refreshThreads failed after settings load', err);
			}
			// info Git 状态属于非关键水合：失败保持空状态
			try {
				await refreshGit();
			} catch (err) {
				console.warn('[renderer-init] refreshGit failed after settings load', err);
			}
			// info MCP 服务与状态属于非关键水合：失败保持空列表
			try {
				const [mcpSt, mcpStatusRes] = await Promise.all([
					shell.invoke('mcp:getServers') as Promise<{ servers?: McpServerConfig[] } | undefined>,
					shell.invoke('mcp:getStatuses') as Promise<{ statuses?: McpServerStatus[] } | undefined>,
				]);
				setMcpServers(mcpSt?.servers ?? []);
				setMcpStatuses(mcpStatusRes?.statuses ?? []);
				_lap('mcp (deferred)');
			} catch {
				/* optional */
			}
		})();
	});
	_lap('init complete');
	} catch (e) {
		hideBootSplash();
		setIpcOk(String(e));
	}
}
