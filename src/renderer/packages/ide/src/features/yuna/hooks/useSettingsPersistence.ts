import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
	type AppColorMode,
	type ThemeTransitionOrigin,
	writeStoredColorMode,
} from '../../../../../agent-chat/src/utils/colorMode';
import type { AppLocale } from '../../../../../agent-chat/src/i18n';
import type { AppAppearanceSettings } from '../../../../../agent-chat/src/utils/appearanceSettings';
import type { ShellLayoutMode } from '../../../../../agent-chat/src/components/shell/shellLayoutStorage';
import type {
	AgentCustomization,
	RoleModelSettings,
	TeamSettings,
} from '../../../../../agent-chat/src/types/agentSettingsTypes';
import type { BotIntegrationConfig } from '../../../../../agent-chat/src/types/botSettingsTypes';
import type { EditorSettings } from '../../../../../agent-chat/src/components/editor/EditorSettingsPanel';
import type { McpServerConfig } from '../../../../../agent-chat/src/types/mcpTypes';
import type {
	UserLlmProvider,
	UserModelEntry,
} from '../../../../../agent-chat/src/utils/modelCatalog';
import type { ProviderIdentitySettings } from '../../../../../agent-chat/src/utils/providerIdentitySettings';
import type { ThinkingLevel } from '../../../../../agent-chat/src/types/ipcTypes';
import type { ModelSpeedId } from '../../../../../../../shared/ai/modelSpeedCapability';
import type { StartupWindowPreference } from '../../../../../agent-chat/src/utils/preferencesSettings';
import { sanitizeAgentNumericFields } from '../../../../../agent-chat/src/utils/agentNumericFieldValidation';
import { buildAgentSettingsPayload } from '../../../../../agent-chat/src/utils/agentSettingsPayload';
import { nullForUndefined } from '../../../../../agent-chat/src/utils/settingsPayloadNull';
import { getDshSettingsShellStore } from '../../../../../agent-chat/src/extensions/dshRuntime/dshSettingsShellStore';

export type LayoutWindowAvailability = Record<ShellLayoutMode, boolean>;

export type UseSettingsPersistenceParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;

	// color mode + transition
	setTransitionOrigin: (origin?: ThemeTransitionOrigin) => void;
	setColorMode: Dispatch<SetStateAction<AppColorMode>>;

	// layout-window availability
	setLayoutWindowAvailability: Dispatch<SetStateAction<LayoutWindowAvailability>>;
	workspace: string | null;

	// settings page UI
	setSettingsPageOpen: Dispatch<SetStateAction<boolean>>;

	// settings persistence inputs
	locale: AppLocale;
	providerIdentity: ProviderIdentitySettings;
	defaultModel: string;
	modelProviders: UserLlmProvider[];
	modelEntries: UserModelEntry[];
	enabledModelIds: string[];
	thinkingByModelId: Record<string, ThinkingLevel>;
	/** per-model 速度档（模型选择器写入；随 models 域整表落盘） */
	speedByModelId: Record<string, ModelSpeedId>;
	maxContextByModelId: Record<string, boolean>;
	/** 模型条目「多模态模型」开关（缺省关闭；随 models 域整表落盘） */
	multimodalByModelId: Record<string, boolean>;
	agentCustomization: AgentCustomization;
	editorSettings: EditorSettings;
	teamSettings: TeamSettings;
	roleModelSettings: RoleModelSettings;
	botIntegrations: BotIntegrationConfig[];
	setBotIntegrations: Dispatch<SetStateAction<BotIntegrationConfig[]>>;
	/** IDE 专属 MCP（洋葱圈外圈）；全量落盘时随 mcp 域写入，替代旧版 mcp.servers 遗留双写 */
	ideMcpServers: McpServerConfig[];
	/** 继承 server 的 IDE 级启停覆盖（洋葱圈覆盖层） */
	mcpOverrides: Record<string, boolean>;
	colorMode: AppColorMode;
	appearanceSettings: AppAppearanceSettings;
	layoutMode: ShellLayoutMode;
	layoutPinnedBySurface: boolean;
	/** 默认启动窗口偏好（并入全量保存，修复 preferences 副本漂移） */
	startupWindowPreference: StartupWindowPreference;
	/** 会话自动滚动开关（并入全量保存，与域级写入同口径） */
	chatAutoScrollEnabled: boolean;
	/** 全局轻提示（保存成功/失败反馈复用现有 toast 通道） */
	showTransientToast?: (ok: boolean, text: string, durationMs?: number) => void;
	/** 保存成功提示文案 */
	saveSuccessMessage: string;
	/** 保存失败提示文案 */
	saveFailureMessage: string;
};

export type UseSettingsPersistenceResult = {
	onPersistLanguage: (loc: AppLocale) => Promise<void>;
	onChangeColorMode: (next: AppColorMode, origin?: ThemeTransitionOrigin) => Promise<void>;
	refreshLayoutWindowAvailability: () => Promise<void>;
	persistSettings: () => Promise<void>;
	onChangeBotIntegrations: (next: BotIntegrationConfig[]) => void;
	closeSettingsPage: () => Promise<void>;
	/** 全量保存是否进行中（用于关闭入口 loading/禁用） */
	isPersistingSettings: boolean;
};

/**
 * 设置项的 IPC 持久化与窗口可用性探测。
 *
 * 行为与原 App.tsx 完全一致：
 *  - colorMode 写入同时写 localStorage、IPC 与 transition origin（用户驱动 vs 系统驱动）；
 *  - persistSettings 把所有 settings slice 一次性写入 main 进程；
 *  - layout window availability 在 mount / workspace 变化 / window focus / visibilitychange 时刷新；
 *  - closeSettingsPage 先 persist 再关闭面板（finally 保证关）。
 */
export function useSettingsPersistence(
	params: UseSettingsPersistenceParams
): UseSettingsPersistenceResult {
	const {
		shell,
		setTransitionOrigin,
		setColorMode,
		setLayoutWindowAvailability,
		workspace,
		setSettingsPageOpen,
		locale,
		providerIdentity,
		defaultModel,
		modelProviders,
		modelEntries,
		enabledModelIds,
		thinkingByModelId,
		speedByModelId,
		maxContextByModelId,
		multimodalByModelId,
		agentCustomization,
		editorSettings,
		teamSettings,
		roleModelSettings,
		botIntegrations,
		setBotIntegrations,
		ideMcpServers,
		mcpOverrides,
		colorMode,
		appearanceSettings,
		layoutMode,
		layoutPinnedBySurface,
		startupWindowPreference,
		chatAutoScrollEnabled,
		showTransientToast,
		saveSuccessMessage,
		saveFailureMessage,
	} = params;

	// info 保存进行中标记：同步防重入，避免连点关闭触发重复全量提交
	const persistingRef = useRef(false);
	// info 保存进行中的可见状态：驱动关闭入口 loading/禁用
	const [isPersistingSettings, setIsPersistingSettings] = useState(false);

	const onPersistLanguage = useCallback(
		async (loc: AppLocale) => {
			if (!shell) {
				return;
			}
			await shell.invoke('settings:set', { language: loc });
		},
		[shell]
	);

	const onChangeColorMode = useCallback(
		async (next: AppColorMode, origin?: ThemeTransitionOrigin) => {
			setTransitionOrigin(origin);
			setColorMode(next);
			writeStoredColorMode(next);
			if (shell) {
				try {
					await shell.invoke('settings:set', { ui: { colorMode: next } });
				} catch (e) {
					console.error('Failed to persist color mode:', e);
				}
			}
		},
		[shell, setTransitionOrigin, setColorMode]
	);

	const refreshLayoutWindowAvailability = useCallback(async () => {
		if (!shell) {
			setLayoutWindowAvailability({ agent: false, editor: false });
			return;
		}
		try {
			const [agentResult, editorResult] = await Promise.all([
				shell.invoke('app:windowSurfaceStatus', 'agent'),
				shell.invoke('app:windowSurfaceStatus', 'editor'),
			]);
			const parseExists = (value: unknown) => {
				if (!value || typeof value !== 'object') {
					return false;
				}
				const result = value as { ok?: boolean; exists?: boolean };
				return !!(result.ok && result.exists);
			};
			setLayoutWindowAvailability({
				agent: parseExists(agentResult),
				editor: parseExists(editorResult),
			});
		} catch {
			setLayoutWindowAvailability({ agent: false, editor: false });
		}
	}, [shell, setLayoutWindowAvailability]);

	useEffect(() => {
		void refreshLayoutWindowAvailability();
	}, [refreshLayoutWindowAvailability, workspace]);

	useEffect(() => {
		const handleFocus = () => {
			void refreshLayoutWindowAvailability();
		};
		const handleVisibilityChange = () => {
			if (!document.hidden) {
				void refreshLayoutWindowAvailability();
			}
		};
		window.addEventListener('focus', handleFocus);
		document.addEventListener('visibilitychange', handleVisibilityChange);
		return () => {
			window.removeEventListener('focus', handleFocus);
			document.removeEventListener('visibilitychange', handleVisibilityChange);
		};
	}, [refreshLayoutWindowAvailability]);

	const persistSettings = useCallback(async () => {
		if (!shell) {
			return;
		}
		// info 同一时刻只允许一次全量提交，重复调用直接忽略
		if (persistingRef.current) {
			return;
		}
		persistingRef.current = true;
		setIsPersistingSettings(true);
		try {
			// info 全量保存前整包清洗行为设置数值字段，非法值不落盘
			const sanitizedAgent = sanitizeAgentNumericFields(agentCustomization);
			await shell.invoke('settings:set', {
				language: locale,
				openAI: { apiKey: undefined, baseURL: undefined, proxyUrl: undefined },
				anthropic: { apiKey: undefined, baseURL: undefined },
				gemini: { apiKey: undefined },
				providerIdentity,
				defaultModel,
				models: {
					providers: modelProviders,
					entries: modelEntries,
					enabledIds: enabledModelIds,
					thinkingByModelId,
					speedByModelId,
					maxContextByModelId,
					multimodalByModelId,
				},
				agent: buildAgentSettingsPayload(sanitizedAgent),
				editor: editorSettings,
				team: nullForUndefined(teamSettings),
				roleModels: nullForUndefined(roleModelSettings),
				bots: { integrations: botIntegrations },
				// info 洋葱圈 mcp 域：仅写 IDE 专属与覆盖层数据，不再回写宿主全局 server 列表
				mcp: { ideServers: ideMcpServers, overrides: mcpOverrides },
				ui: {
					colorMode,
					fontPreset: appearanceSettings.uiFontPreset,
					uiFontPreset: appearanceSettings.uiFontPreset,
					codeFontPreset: appearanceSettings.codeFontPreset,
					themePresetId: appearanceSettings.themePresetId,
					accentColor: appearanceSettings.accentColor,
					backgroundColor: appearanceSettings.backgroundColor,
					foregroundColor: appearanceSettings.foregroundColor,
					translucentSidebar: appearanceSettings.translucentSidebar,
					contrast: appearanceSettings.contrast,
					usePointerCursors: appearanceSettings.usePointerCursors,
					uiFontSize: appearanceSettings.uiFontSize,
					codeFontSize: appearanceSettings.codeFontSize,
					...(layoutPinnedBySurface ? {} : { layoutMode }),
				},
				// info 偏好域并入全量保存：修复双 store 分叉（preferences 副本只在域级 debounce 写入，全量保存缺域导致副本漂移）
				preferences: { startupWindow: startupWindowPreference, chatAutoScroll: chatAutoScrollEnabled },
			});
			showTransientToast?.(true, saveSuccessMessage);
		} catch (e) {
			// info 失败不再只写控制台：通过 toast 暴露给用户，便于重试
			console.error('Failed to persist settings:', e);
			showTransientToast?.(false, saveFailureMessage);
		} finally {
			persistingRef.current = false;
			setIsPersistingSettings(false);
		}
	}, [
		shell,
		modelProviders,
		defaultModel,
		modelEntries,
		enabledModelIds,
		thinkingByModelId,
		speedByModelId,
		maxContextByModelId,
		multimodalByModelId,
		providerIdentity,
		agentCustomization,
		editorSettings,
		locale,
		ideMcpServers,
		mcpOverrides,
		teamSettings,
		roleModelSettings,
		botIntegrations,
		colorMode,
		appearanceSettings,
		layoutMode,
		layoutPinnedBySurface,
		startupWindowPreference,
		chatAutoScrollEnabled,
		showTransientToast,
		saveSuccessMessage,
		saveFailureMessage,
	]);

	const onChangeBotIntegrations = useCallback(
		(next: BotIntegrationConfig[]) => {
			setBotIntegrations(next);
			if (!shell) {
				return;
			}
			void (async () => {
				try {
					await shell.invoke('settings:set', {
						bots: { integrations: next },
					});
				} finally {
					// info 后台尽力而为同步到 Channels 运行时（失败静默，状态徽标兜底可见）
					try {
						await shell.invoke('settings:syncBotChannels', { integrations: next });
					} catch {
						/* 状态徽标兜底展示 */
					} finally {
						// info 同步结束（成功或失败）后广播事件，面板即时刷新运行状态徽标
						window.dispatchEvent(new Event('bots-channels-synced'));
					}
				}
			})();
		},
		[shell, setBotIntegrations]
	);

	/** 离开设置页：先写盘（保存中禁止重复关闭），无论成败最后关闭面板。 */
	const closeSettingsPage = useCallback(async () => {
		// info 保存进行中忽略重复关闭请求，避免并发全量提交
		if (persistingRef.current) {
			return;
		}
		try {
			await persistSettings();
		} finally {
			setSettingsPageOpen(false);
			// info 官方 shell 语义：设置对话框关闭时清空 sidebar.settings store seat
			//      （open=false + activeId 清空），插件下次 openSection 才能重新触发落点
			getDshSettingsShellStore().create().actions.close();
		}
	}, [persistSettings, setSettingsPageOpen]);

	return {
		onPersistLanguage,
		onChangeColorMode,
		refreshLayoutWindowAvailability,
		persistSettings,
		onChangeBotIntegrations,
		closeSettingsPage,
		isPersistingSettings,
	};
}
