import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
	applyThemePresetToAppearance,
	applyAppearanceSettingsToDom,
	appearanceToUiPatch,
	defaultAppearanceSettings,
	nativeWindowChromeFromAppearance,
	normalizeAppearanceSettings,
	replaceBuiltinChromeColorsForScheme,
	shouldMigrateChromeWhenLeavingScheme,
	type AppAppearanceSettings,
} from '../utils/appearanceSettings';
import { useAppColorScheme } from '../utils/useAppColorScheme';
import {
	type AppColorMode,
	normalizeColorMode,
	readPrefersDark,
	readStoredColorMode,
	resolveEffectiveScheme,
} from '../utils/colorMode';
import { ensureEditorThemeForAppearance } from '../utils/monacoSetup';
import {
	INITIAL_WINDOW_THEME_STORAGE_KEY,
	persistInitialWindowThemeSnapshot,
	type InitialWindowThemeSnapshot,
} from '../utils/initialWindowTheme';
import type { AppLocale, TFunction } from '../i18n';
import type {
	AppShellChromeCoreValue,
	AppShellChromeLayoutValue,
	AppShellChromeThemeValue,
	AppShellSettingsValue,
	AppShellWorkspaceValue,
} from '../components/shell/appShellContexts';
import type { ShellLayoutMode } from '../components/shell/shellLayoutStorage';
import type { useSettings } from '../hooks/useSettings';

type SettingsHook = ReturnType<typeof useSettings>;

export type UseAppShellSlicesParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	t: TFunction;
	setLocale: (locale: AppLocale) => void;
	locale: AppLocale;

	initialThemeSnapshot: InitialWindowThemeSnapshot | null;

	layoutPinnedBySurface: boolean;
	appSurface: ShellLayoutMode | undefined;
	shellLayoutStorageKey: string;
	sidebarLayoutStorageKey: string;

	workspaceManager: AppShellWorkspaceValue;
	settings: SettingsHook;
};

export type UseAppShellSlicesResult = {
	chromeCoreSlice: AppShellChromeCoreValue;
	chromeLayoutSlice: AppShellChromeLayoutValue;
	chromeThemeSlice: AppShellChromeThemeValue;
	workspaceSlice: AppShellWorkspaceValue;
	settingsSlice: AppShellSettingsValue;

	colorMode: AppColorMode;
	setColorMode: Dispatch<SetStateAction<AppColorMode>>;
	appearanceSettings: AppAppearanceSettings;
	setAppearanceSettings: Dispatch<SetStateAction<AppAppearanceSettings>>;
	effectiveScheme: 'light' | 'dark';
};

/**
 * 顶层 `App` 组件中 5 个 slice 的组装与跨 slice 的主题级联 effect。
 *
 * 行为与原 App 函数体一致：
 *  - 自管 colorMode + appearanceSettings + 主题切换迁移；
 *  - 主题级联 effect：
 *      1. effectiveScheme 变化时迁移 appearance（保留 themePreset 重算颜色，或对自定义主题保留必要的浅/深迁移）；
 *      2. 同步 DOM CSS 变量 + 持久化窗口外观快照 + 通过 IPC 写入主进程 chrome；
 *  - 5 个 useMemo slice 按"窄 context"原则切分，避免 git 大对象更新触发外围组件重渲染。
 */
export function useAppShellSlices(params: UseAppShellSlicesParams): UseAppShellSlicesResult {
	const {
		shell,
		t,
		setLocale,
		locale,
		initialThemeSnapshot,
		layoutPinnedBySurface,
		appSurface,
		shellLayoutStorageKey,
		sidebarLayoutStorageKey,
		workspaceManager,
		settings,
	} = params;

	const [colorMode, setColorMode] = useState<AppColorMode>(
		() => initialThemeSnapshot?.colorMode ?? readStoredColorMode()
	);
	const [appearanceSettings, setAppearanceSettings] = useState<AppAppearanceSettings>(
		() => initialThemeSnapshot?.appearanceSettings ?? defaultAppearanceSettings()
	);
	const { effectiveScheme, setTransitionOrigin } = useAppColorScheme({ colorMode });
	// info 编辑器主题跟随外观预设（背景/前景/accent 派生）；内置默认外观即出厂 void 主题
	const monacoChromeTheme = ensureEditorThemeForAppearance(appearanceSettings, effectiveScheme);

	const effectiveSchemePrevRef = useRef(effectiveScheme);
	const shellRef = useRef(shell);
	shellRef.current = shell;

	useEffect(() => {
		const prevScheme = effectiveSchemePrevRef.current;
		if (prevScheme !== effectiveScheme) {
			effectiveSchemePrevRef.current = effectiveScheme;
			setAppearanceSettings((cur) => {
				if (cur.themePresetId !== 'custom') {
					const next = applyThemePresetToAppearance(cur, cur.themePresetId, effectiveScheme);
					const s = shellRef.current;
					if (s) {
						queueMicrotask(() => {
							void s.invoke('settings:set', {
								ui: {
									themePresetId: next.themePresetId,
									accentColor: next.accentColor,
									backgroundColor: next.backgroundColor,
									foregroundColor: next.foregroundColor,
									contrast: next.contrast,
									translucentSidebar: next.translucentSidebar,
								},
							});
						});
					}
					return next;
				}
				if (!shouldMigrateChromeWhenLeavingScheme(cur, prevScheme)) {
					return cur;
				}
				const next = replaceBuiltinChromeColorsForScheme(cur, effectiveScheme);
				const s = shellRef.current;
				if (s) {
					queueMicrotask(() => {
						void s.invoke('settings:set', {
							ui: {
								themePresetId: next.themePresetId,
								accentColor: next.accentColor,
								backgroundColor: next.backgroundColor,
								foregroundColor: next.foregroundColor,
								contrast: next.contrast,
								translucentSidebar: next.translucentSidebar,
							},
						});
					});
				}
				return next;
			});
		}
	}, [effectiveScheme]);

	// info 外观变更即时持久化到主进程 electron-store（上次持久化签名 ref，null 表示首帧未写）
	const appearancePersistSigRef = useRef<string | null>(null);

	useEffect(() => {
		// info 外观签名（colorMode + 全量外观字段），与 persistSettings 的 ui 外观域字段一致
		const sig = JSON.stringify([colorMode, appearanceSettings]);
		const prevSig = appearancePersistSigRef.current;
		appearancePersistSigRef.current = sig;
		// info 首帧只记录签名不写盘：初值来自快照/默认值，直接写盘会把默认值覆盖进存储（快照自愈逻辑依赖存储为空判定）
		if (prevSig === null || prevSig === sig) {
			return;
		}
		// info debounce 合并高频变更（颜色拖拽/字号调节），静止 500ms 后落盘
		const timer = setTimeout(() => {
			const s = shellRef.current;
			if (!s) {
				return;
			}
			void s.invoke('settings:set', {
				ui: appearanceToUiPatch(appearanceSettings, colorMode),
			});
		}, 500);
		return () => {
			clearTimeout(timer);
		};
	}, [colorMode, appearanceSettings]);

	// 合并 appearanceSettings 相关的 DOM 更新，减少级联渲染
	useEffect(() => {
		applyAppearanceSettingsToDom(appearanceSettings, effectiveScheme);
		persistInitialWindowThemeSnapshot({
			colorMode,
			effectiveScheme,
			appearanceSettings,
		});
		if (!shell) {
			return;
		}
		const c = nativeWindowChromeFromAppearance(appearanceSettings, effectiveScheme, {
			settingsPageOpen: settings.settingsPageOpen,
		});
		void shell.invoke('theme:applyChrome', {
			scheme: effectiveScheme,
			backgroundColor: c.backgroundColor,
			titleBarColor: c.titleBarColor,
			symbolColor: c.symbolColor,
		});
	}, [shell, colorMode, appearanceSettings, effectiveScheme, settings.settingsPageOpen]);

	// info 跨窗口主题同步：主窗口外观变更写入共享 localStorage 快照（同 origin 所有 yuna 窗口可见），
	// info 独立窗口（全能终端/浏览器）经 storage 事件解析新快照并跟随切换。
	// info 防环：收到的快照与当前主题签名一致时跳过 setState（本窗口写回相同值不再级联）。
	const crossWindowThemeSigRef = useRef<string | null>(null);
	useEffect(() => {
		crossWindowThemeSigRef.current = JSON.stringify([colorMode, appearanceSettings]);
	}, [colorMode, appearanceSettings]);

	useEffect(() => {
		const onStorage = (event: StorageEvent) => {
			if (event.key !== INITIAL_WINDOW_THEME_STORAGE_KEY || !event.newValue) {
				return;
			}
			try {
				const payload = JSON.parse(event.newValue) as { colorMode?: unknown; scheme?: unknown; ui?: unknown };
				const colorMode = normalizeColorMode(payload.colorMode);
				const prefersDark = readPrefersDark();
				const effectiveScheme =
					payload.scheme === 'light' || payload.scheme === 'dark'
						? payload.scheme
						: resolveEffectiveScheme(colorMode, prefersDark);
				const appearanceSettings = normalizeAppearanceSettings(
					payload.ui as Partial<Record<string, unknown>> | null,
					effectiveScheme
				);
				const sig = JSON.stringify([colorMode, appearanceSettings]);
				if (crossWindowThemeSigRef.current === sig) {
					return;
				}
				crossWindowThemeSigRef.current = sig;
				setColorMode(colorMode);
				setAppearanceSettings(appearanceSettings);
			} catch {
				/* ignore */
			}
		};
		window.addEventListener('storage', onStorage);
		return () => window.removeEventListener('storage', onStorage);
	}, [setColorMode, setAppearanceSettings]);

	const [ipcOk, setIpcOk] = useState<string>('…');

	const {
		workspace,
		setWorkspace,
		folders,
		foldersVersion,
		refreshFolders,
		refreshWorkspaceRecents,
		addReferenceFolder,
		removeReferenceFolder,
		referenceActionBusy,
		workspaceFileListRef,
		workspaceFileListVersion,
		ensureWorkspaceFileListLoaded,
		searchFiles,
		homeRecents,
		setHomeRecents,
		folderRecents,
		setFolderRecents,
		recentEntries,
		clearRecents,
		removeRecentByPath,
		workspaceFileRecents,
		refsByPath,
		workspaceAliases,
		setWorkspaceAliases,
		hiddenAgentWorkspacePaths,
		setHiddenAgentWorkspacePaths,
		collapsedAgentWorkspacePaths,
		setCollapsedAgentWorkspacePaths,
	} = workspaceManager;

	const {
		modelProviders,
		defaultModel,
		modelEntries,
		enabledModelIds,
		thinkingByModelId,
		setThinkingByModelId,
		maxContextByModelId,
		setMaxContextByModelId,
		multimodalByModelId,
		setMultimodalByModelId,
		providerIdentity,
		setProviderIdentity,
		providerIdentityOverrides,
		setProviderIdentityOverrides,
		providerProxyOverrides,
		setProviderProxyOverrides,
		globalProxy,
		hasSelectedModel,
		modelPickerItems,
		modelPillLabel,
		isModelVisionEnabled,
		agentCustomization,
		setAgentCustomization,
		refreshWorkspaceDiskSkills,
		promptTemplates,
		mergedAgentCustomization,
		onChangeMergedAgentCustomization,
		editorSettings,
		setEditorSettings,
		mcpServers,
		setMcpServers,
		mcpStatuses,
		setMcpStatuses,
		ideMcpServers,
		setIdeMcpServers,
		ideMcpStatuses,
		setIdeMcpStatuses,
		mcpOverrides,
		setMcpOverrides,
		globalSkills,
		refreshGlobalSkills,
		settingsPageOpen,
		setSettingsPageOpen,
		settingsInitialNav,
		settingsOpenPending,
		openSettingsPage: openSettingsPageBase,
		onPickDefaultModel,
		onChangeModelEntries,
		onChangeModelProviders,
		onChangeProviderIdentity,
		onChangeProviderIdentityOverride,
		onChangeProviderProxyOverride,
		onChangeGlobalProxy,
		onChangeEditorSettings,
		onChangeTeamSettings,
		onChangeRoleModelSettings,
		onRefreshMcpStatuses,
		onRefreshMcpServers,
		onStartMcpServer,
		onStopMcpServer,
		onRestartMcpServer,
		onRefreshIdeMcpStatuses,
		onStartIdeMcpServer,
		onStopIdeMcpServer,
		onSaveIdeMcpServer,
		onDeleteIdeMcpServer,
		onToggleInheritedMcp,
		onChangeIdeMcpServers,
		applyLoadedSettings,
		teamSettings,
		setTeamSettings,
		roleModelSettings,
		botIntegrations,
		setBotIntegrations,
		capabilitySettings,
		setCapabilitySettings,
		startupWindowPreference,
		onChangeStartupWindowPreference,
	} = settings;

	const chromeCoreSlice = useMemo(
		(): AppShellChromeCoreValue => ({ shell, t, setLocale, locale }),
		[shell, t, setLocale, locale]
	);

	const chromeLayoutSlice = useMemo(
		(): AppShellChromeLayoutValue => ({
			ipcOk,
			setIpcOk,
			layoutPinnedBySurface,
			appSurface,
			shellLayoutStorageKey,
			sidebarLayoutStorageKey,
		}),
		[
			ipcOk,
			setIpcOk,
			layoutPinnedBySurface,
			appSurface,
			shellLayoutStorageKey,
			sidebarLayoutStorageKey,
		]
	);

	const chromeThemeSlice = useMemo(
		(): AppShellChromeThemeValue => ({
			colorMode,
			setColorMode,
			appearanceSettings,
			setAppearanceSettings,
			effectiveScheme,
			setTransitionOrigin,
			monacoChromeTheme,
		}),
		[
			colorMode,
			setColorMode,
			appearanceSettings,
			setAppearanceSettings,
			effectiveScheme,
			setTransitionOrigin,
			monacoChromeTheme,
		]
	);

	const workspaceSlice = useMemo(
		(): AppShellWorkspaceValue => ({
			workspace,
			setWorkspace,
			folders,
			foldersVersion,
			refreshFolders,
			refreshWorkspaceRecents,
			addReferenceFolder,
			removeReferenceFolder,
			referenceActionBusy,
			workspaceFileListRef,
			workspaceFileListVersion,
			ensureWorkspaceFileListLoaded,
			searchFiles,
			homeRecents,
			setHomeRecents,
			folderRecents,
			setFolderRecents,
			recentEntries,
			clearRecents,
			removeRecentByPath,
			workspaceFileRecents,
			refsByPath,
			workspaceAliases,
			setWorkspaceAliases,
			hiddenAgentWorkspacePaths,
			setHiddenAgentWorkspacePaths,
			collapsedAgentWorkspacePaths,
			setCollapsedAgentWorkspacePaths,
		}),
		[
			workspace,
			setWorkspace,
			folders,
			foldersVersion,
			refreshFolders,
			refreshWorkspaceRecents,
			addReferenceFolder,
			removeReferenceFolder,
			referenceActionBusy,
			workspaceFileListRef,
			workspaceFileListVersion,
			ensureWorkspaceFileListLoaded,
			searchFiles,
			homeRecents,
			setHomeRecents,
			folderRecents,
			setFolderRecents,
			recentEntries,
			clearRecents,
			removeRecentByPath,
			workspaceFileRecents,
			refsByPath,
			workspaceAliases,
			setWorkspaceAliases,
			hiddenAgentWorkspacePaths,
			setHiddenAgentWorkspacePaths,
			collapsedAgentWorkspacePaths,
			setCollapsedAgentWorkspacePaths,
		]
	);

	const settingsSlice = useMemo(
		(): AppShellSettingsValue => ({
			modelProviders,
			defaultModel,
			modelEntries,
			enabledModelIds,
			thinkingByModelId,
			setThinkingByModelId,
			maxContextByModelId,
			setMaxContextByModelId,
			multimodalByModelId,
			setMultimodalByModelId,
			providerIdentity,
			setProviderIdentity,
			providerIdentityOverrides,
			setProviderIdentityOverrides,
			providerProxyOverrides,
			setProviderProxyOverrides,
			globalProxy,
			hasSelectedModel,
			modelPickerItems,
			modelPillLabel,
			isModelVisionEnabled,
			agentCustomization,
			setAgentCustomization,
			refreshWorkspaceDiskSkills,
			promptTemplates,
			mergedAgentCustomization,
			onChangeMergedAgentCustomization,
			teamSettings,
			setTeamSettings,
			roleModelSettings,
			botIntegrations,
			setBotIntegrations,
			capabilitySettings,
			setCapabilitySettings,
			startupWindowPreference,
			onChangeStartupWindowPreference,
			editorSettings,
			setEditorSettings,
			mcpServers,
			setMcpServers,
			mcpStatuses,
			setMcpStatuses,
			ideMcpServers,
			setIdeMcpServers,
			ideMcpStatuses,
			setIdeMcpStatuses,
			mcpOverrides,
			setMcpOverrides,
			globalSkills,
			refreshGlobalSkills,
			settingsPageOpen,
			setSettingsPageOpen,
			settingsInitialNav,
			settingsOpenPending,
			openSettingsPageBase,
			onPickDefaultModel,
			onChangeModelEntries,
			onChangeModelProviders,
			onChangeProviderIdentity,
			onChangeProviderIdentityOverride,
		onChangeProviderProxyOverride,
			onChangeGlobalProxy,
			onChangeEditorSettings,
			onChangeTeamSettings,
			onChangeRoleModelSettings,
			onRefreshMcpStatuses,
			onRefreshMcpServers,
			onStartMcpServer,
			onStopMcpServer,
			onRestartMcpServer,
			onRefreshIdeMcpStatuses,
			onStartIdeMcpServer,
			onStopIdeMcpServer,
			onSaveIdeMcpServer,
			onDeleteIdeMcpServer,
			onToggleInheritedMcp,
			onChangeIdeMcpServers,
			applyLoadedSettings,
		}),
		[
			modelProviders,
			defaultModel,
			modelEntries,
			enabledModelIds,
			thinkingByModelId,
			setThinkingByModelId,
			maxContextByModelId,
			setMaxContextByModelId,
			multimodalByModelId,
			setMultimodalByModelId,
			providerIdentity,
			setProviderIdentity,
			providerIdentityOverrides,
			setProviderIdentityOverrides,
			providerProxyOverrides,
			setProviderProxyOverrides,
			globalProxy,
			hasSelectedModel,
			modelPickerItems,
			modelPillLabel,
			isModelVisionEnabled,
			agentCustomization,
			setAgentCustomization,
			refreshWorkspaceDiskSkills,
			promptTemplates,
			mergedAgentCustomization,
			onChangeMergedAgentCustomization,
			botIntegrations,
			setBotIntegrations,
			capabilitySettings,
			setCapabilitySettings,
			startupWindowPreference,
			onChangeStartupWindowPreference,
			editorSettings,
			setEditorSettings,
			mcpServers,
			setMcpServers,
			mcpStatuses,
			setMcpStatuses,
			ideMcpServers,
			setIdeMcpServers,
			ideMcpStatuses,
			setIdeMcpStatuses,
			mcpOverrides,
			setMcpOverrides,
			globalSkills,
			refreshGlobalSkills,
			settingsPageOpen,
			setSettingsPageOpen,
			settingsInitialNav,
			settingsOpenPending,
			openSettingsPageBase,
			onPickDefaultModel,
			onChangeModelEntries,
			onChangeModelProviders,
			onChangeProviderIdentity,
			onChangeProviderIdentityOverride,
		onChangeProviderProxyOverride,
			onChangeGlobalProxy,
			onChangeEditorSettings,
			onChangeTeamSettings,
			onChangeRoleModelSettings,
			onRefreshMcpStatuses,
			onRefreshMcpServers,
			onStartMcpServer,
			onStopMcpServer,
			onRestartMcpServer,
			onRefreshIdeMcpStatuses,
			onStartIdeMcpServer,
			onStopIdeMcpServer,
			onSaveIdeMcpServer,
			onDeleteIdeMcpServer,
			onToggleInheritedMcp,
			onChangeIdeMcpServers,
			applyLoadedSettings,
			teamSettings,
			setTeamSettings,
			roleModelSettings,
		]
	);

	return {
		chromeCoreSlice,
		chromeLayoutSlice,
		chromeThemeSlice,
		workspaceSlice,
		settingsSlice,
		colorMode,
		setColorMode,
		appearanceSettings,
		setAppearanceSettings,
		effectiveScheme,
	};
}
