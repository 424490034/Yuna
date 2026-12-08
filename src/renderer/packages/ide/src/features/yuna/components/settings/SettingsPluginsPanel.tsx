import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { PluginInstallScope, PluginPanelState } from '../../types/pluginMarketplaceTypes';
import type { PluginRuntimeState } from '../../types/pluginRuntimeTypes';
import { useI18n } from '../../i18n';
import { settingsOverlayConfirm } from './SettingsOverlayShells';
import {
	PluginUpgradePreviewModal,
	isBlockedPreviewReason,
	resolvePreviewRowReason,
	type PluginUpgradePreviewRow,
} from './PluginUpgradePreviewModal';
import { PluginBundleRowsModal, type PluginBundleRowRow } from './PluginBundleRowsModal';
import { PluginAutoUpdateCard } from './plugins/PluginAutoUpdateCard';
import { PluginConfigModal } from './plugins/PluginConfigModal';
import { PluginDoctorModal } from './plugins/PluginDoctorModal';
import { PluginFeatureBadges } from './plugins/PluginFeatureBadges';
import { summarizePluginFeatures, type PluginFeatureSummary } from './plugins/pluginFeatureSummary';
import {
  DshRowConfigView,
  countRowConfigContributions,
} from './plugins/DshRowConfigView';
import { pluginSlotRegistry, type PluginSlotContext } from '../../extensions/pluginSlotsCore';
import { getDshSettingsShellStore } from '../../extensions/dshRuntime/dshSettingsShellStore';

type ShellApi = NonNullable<Window['yunaShell']>;

type Props = {
	shell: ShellApi | null;
};

type BannerKind = 'success' | 'error' | 'info';
type ToastState = { key: number; kind: BannerKind; text: string; visible: boolean } | null;

const PLUGIN_TOAST_EXIT_MS = 220;

function IconRefresh({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M21 12a9 9 0 1 1-2.64-6.36" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M21 3v6h-6" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconTrash({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6" strokeLinecap="round" />
		</svg>
	);
}

function IconFolder({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M3 7h6l2 2h10v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M3 7V5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v2" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconFolderPlus({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M3 7h6l2 2h10v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M3 7V5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v2" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M12 12v5M9.5 14.5h5" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconPlug({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M12 22v-6M9 8V2M15 8V2M12 16a4 4 0 00-4-4V8h8v4a4 4 0 00-4 4z" strokeLinecap="round" />
		</svg>
	);
}

function IconSettings({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="12" cy="12" r="3" />
			<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconStethoscope({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M6 3v6a4 4 0 0 0 8 0V3" strokeLinecap="round" />
			<path d="M10 13v4a4 4 0 0 0 8 0v-2" strokeLinecap="round" />
			<circle cx="18" cy="11" r="2" />
		</svg>
	);
}

function Badge({ text, tone = 'default' }: { text: string; tone?: 'default' | 'success' | 'warn' }) {
	return <span className={`ref-settings-plugins-badge ref-settings-plugins-badge--${tone}`}>{text}</span>;
}

/** 插件贡献渲染结果归一（同 PluginSlotOutlet 口径：null/boolean/非法形态渲染为空） */
function normalizePluginNode(rendered: unknown): ReactNode {
	if (rendered === null || rendered === undefined || typeof rendered === 'boolean') {
		return null;
	}
	if (typeof rendered === 'string' || typeof rendered === 'number') {
		return rendered;
	}
	if (typeof rendered === 'object') {
		return rendered as ReactNode;
	}
	return null;
}

export function SettingsPluginsPanel({ shell }: Props) {
	const { t } = useI18n();
	const [state, setState] = useState<PluginPanelState | null>(null);
	const [runtimeState, setRuntimeState] = useState<PluginRuntimeState | null>(null);
	const [loading, setLoading] = useState(true);
	const [busyKey, setBusyKey] = useState<string | null>(null);
	const [toast, setToast] = useState<ToastState>(null);
	// info 官方 sidebar.settings store seat：插件经 openSection(id) 请求打开设置分区，
	//      宿主订阅快照把落点映射到对应插件的配置视图（分区 id = 插件包名）
	const settingsShell = getDshSettingsShellStore();
	const settingsShellSnapshot = useSyncExternalStore(
		settingsShell.subscribe,
		settingsShell.getSnapshot,
		settingsShell.getSnapshot,
	);
	// info 升级 dry-run 预览弹窗（预览确认后才触发真实升级）
	const [upgradePreview, setUpgradePreview] = useState<{
		pluginName: string;
		marketplaceName: string;
		scope: PluginInstallScope;
		rows: PluginUpgradePreviewRow[];
	} | null>(null);
	const [upgradeBusy, setUpgradeBusy] = useState(false);
	// info 插件配置弹窗目标（null 表示关闭）
	const [configTarget, setConfigTarget] = useState<{
		installDir: string;
		pluginName: string;
		/** 插件贡献键（详情槽位过滤；无客户端分区页的插件为空） */
		pluginId?: string;
	} | null>(null);
	// info DSH 行配置视图目标（官方 plugins.row.config 槽：包内有注册时点配置切到该视图，null 表示关闭）
	const [rowConfigTarget, setRowConfigTarget] = useState<{
		pluginId: string;
		pluginName: string;
		rowId: string;
		description: string | null;
	} | null>(null);
	// info 插件诊断弹窗目标（null 表示关闭）
	const [doctorTarget, setDoctorTarget] = useState<{ installDir: string; pluginName: string } | null>(null);
	// info bundle patch 行级开关弹窗（null 表示关闭；行视图来自 plugins:listBundleRows）
	const [bundleRowsTarget, setBundleRowsTarget] = useState<{ installDir: string; pluginName: string } | null>(null);
	const [bundleRows, setBundleRows] = useState<PluginBundleRowRow[]>([]);
	const [bundleRowsBusyId, setBundleRowsBusyId] = useState<string | null>(null);
	const toastTimerRef = useRef<number | null>(null);
	const toastExitTimerRef = useRef<number | null>(null);

	// info 插件客户端槽位装配已移交全局挂载点 PluginSlotActivatorMount（避免双挂载互踩回收）
	// info 订阅槽位注册表版本：插件异步激活注册 rowConfig 贡献后，配置入口与切页视图自动刷新
	const slotVersion = useSyncExternalStore(
		pluginSlotRegistry.subscribe,
		pluginSlotRegistry.getVersion,
		pluginSlotRegistry.getVersion,
	);
	void slotVersion;

	const clearToastTimer = useCallback(() => {
		if (toastTimerRef.current !== null) {
			window.clearTimeout(toastTimerRef.current);
			toastTimerRef.current = null;
		}
		if (toastExitTimerRef.current !== null) {
			window.clearTimeout(toastExitTimerRef.current);
			toastExitTimerRef.current = null;
		}
	}, []);

	const hideToast = useCallback(() => {
		setToast((current) => (current ? { ...current, visible: false } : current));
		toastExitTimerRef.current = window.setTimeout(() => {
			setToast(null);
			toastExitTimerRef.current = null;
		}, PLUGIN_TOAST_EXIT_MS);
	}, []);

	const setToastText = useCallback(
		(kind: BannerKind, text: string) => {
			clearToastTimer();
			if (!text.trim()) {
				setToast(null);
				return;
			}
			setToast((prev) => ({
				key: (prev?.key ?? 0) + 1,
				kind,
				text,
				visible: true,
			}));
			toastTimerRef.current = window.setTimeout(() => {
				toastTimerRef.current = null;
				hideToast();
			}, kind === 'error' ? 4200 : 2600);
		},
		[clearToastTimer, hideToast]
	);

	const loadState = useCallback(async () => {
		if (!shell) {
			setState(null);
			setRuntimeState(null);
			setLoading(false);
			return;
		}
		setLoading(true);
		try {
			const [next, runtime] = (await Promise.all([
				shell.invoke('plugins:getState'),
				shell.invoke('plugins:getRuntimeState'),
			])) as [PluginPanelState, PluginRuntimeState];
			setState(next);
			setRuntimeState(runtime);
		} catch (error) {
			setToastText('error', error instanceof Error ? error.message : t('settings.plugins.loadFailed'));
		} finally {
			setLoading(false);
		}
	}, [setToastText, shell, t]);

	useEffect(() => {
		void loadState();
	}, [loadState]);

	useEffect(() => {
		if (!shell?.subscribePluginsChanged) {
			return;
		}
		return shell.subscribePluginsChanged(() => {
			void loadState();
		});
	}, [loadState, shell]);

	useEffect(
		() => () => {
			clearToastTimer();
			setToast(null);
		},
		[clearToastTimer]
	);

	const installedPlugins = useMemo(() => state?.installed ?? [], [state]);

	// info 官方 sidebar.settings store seat 落点消费：插件 openSection(分区 id) 后，
	//      分区 id（= 插件包名）命中已安装插件时打开该插件配置视图（官方「设置对话框落到
	//      指定分区」的宿主同语义；面板未挂载或无命中时静默，插件自身有降级路由）
	useEffect(() => {
		if (!settingsShellSnapshot.open || !settingsShellSnapshot.activeId) {
			return;
		}
		const target = installedPlugins.find((plugin) => plugin.pluginName === settingsShellSnapshot.activeId);
		if (target) {
			setConfigTarget({
				installDir: target.installDir,
				pluginName: target.displayName,
				pluginId: `${target.scope}:${target.installDir.replace(/\\/g, '/')}`,
			});
		}
	}, [settingsShellSnapshot, installedPlugins]);

	// info 插件客户端设置页判定（官方 settings.section 分区页 = 登录/账号配置所在）：
	//      有 detail 或 rowConfig 贡献的插件，卡片配置入口高亮为「登录 / 设置」
	const hasClientSettingsPage = useMemo(() => {
		void slotVersion;
		const detailEntries = pluginSlotRegistry.list('settings.plugins.detail');
		return (plugin: { scope: string; installDir: string }): boolean => {
			const key = `${plugin.scope}:${plugin.installDir.replace(/\\/g, '/')}`;
			return detailEntries.some((entry) => entry.pluginId === key) || countRowConfigContributions(key) > 0;
		};
	}, [slotVersion]);

	/** 渲染插件设置分区图标（官方 settings.section.icon：按分区 id 过滤，owner {size, active}） */
	const renderSectionIcon = useCallback(
		(sectionId: string): ReactNode => {
			void slotVersion;
			const first = pluginSlotRegistry
				.list('settings.plugins.sectionIcon')
				.find((entry) => entry.entryId === sectionId && typeof entry.renderer === 'function');
			if (!first) {
				return null;
			}
			try {
				const context = {
					threadId: null,
					workspaceRoot: null,
					activeWorkflowId: null,
					t,
					// info 官方 owner props：settings shell 导航行内 {size, active}（currentColor 上下文）
					size: 16,
					active: false,
				} as PluginSlotContext;
				return normalizePluginNode(first.renderer(context));
			} catch {
				// info 同 PluginSlotOutlet 口径：插件渲染缺陷不拖垮设置面板
				return null;
			}
		},
		[slotVersion, t],
	);

	const runtimeByInstallDir = useMemo(() => {
		const conflicts = runtimeState?.contributionConflicts ?? [];
		const map = new Map<
			string,
			{
				skills: number;
				skillSlugs: string[];
				commands: number;
				mcpServers: number;
				featureSummary: PluginFeatureSummary | null;
			}
		>();
		for (const plugin of runtimeState?.plugins ?? []) {
			const skillSlugs = [...new Set(plugin.skills.map((skill) => skill.slug.trim()).filter(Boolean))].sort((a, b) =>
				a.localeCompare(b)
			);
			map.set(plugin.installDir, {
				skills: plugin.skills.length,
				skillSlugs,
				commands: plugin.commands.length,
				mcpServers: plugin.mcpServers.length,
				featureSummary: summarizePluginFeatures({ plugin, conflicts }),
			});
		}
		return map;
	}, [runtimeState]);

	const invokePluginAction = useCallback(
		async (
			busy: string,
			channel: string,
			payload: Record<string, unknown>,
			successText?: string
		) => {
			if (!shell) {
				return false;
			}
			setBusyKey(busy);
			try {
				const result = (await shell.invoke(channel, payload)) as { ok?: boolean; error?: string };
				if (!result?.ok) {
					setToastText('error', result?.error || t('settings.plugins.operationFailed'));
					return false;
				}
				if (successText) {
					setToastText('success', successText);
				}
				await loadState();
				return true;
			} catch (error) {
				setToastText('error', error instanceof Error ? error.message : t('settings.plugins.operationFailed'));
				return false;
			} finally {
				setBusyKey(null);
			}
		},
		[loadState, shell, t, setToastText]
	);

	const handlePreviewUpgrade = useCallback(
		async (marketplaceName: string, pluginName: string, scope: PluginInstallScope) => {
			if (!shell || !marketplaceName) {
				return;
			}
			setBusyKey(`upgrade-preview:${marketplaceName}:${pluginName}:${scope}`);
			try {
				const result = (await shell.invoke('plugins:previewUpgrade', {
					marketplaceName,
					pluginName,
					scope,
				})) as { ok?: boolean; error?: string; rows?: PluginUpgradePreviewRow[] };
				if (!result?.ok) {
					setToastText('error', result?.error || t('settings.plugins.operationFailed'));
					return;
				}
				setUpgradePreview({
					pluginName,
					marketplaceName,
					scope,
					rows: Array.isArray(result.rows) ? result.rows : [],
				});
			} catch (error) {
				setToastText('error', error instanceof Error ? error.message : t('settings.plugins.operationFailed'));
			} finally {
				setBusyKey(null);
			}
		},
		[setToastText, shell, t]
	);

	const handleConfirmUpgrade = useCallback(async () => {
		const pending = upgradePreview;
		if (!shell || !pending) {
			return;
		}
		// info 降级/非法版本不得执行真实升级（按钮已禁用，此处兜底防绕过）
		if (pending.rows.some((row) => isBlockedPreviewReason(resolvePreviewRowReason(row)))) {
			setToastText('error', t('settings.plugins.upgradeBlockedHint'));
			return;
		}
		setUpgradeBusy(true);
		try {
			const result = (await shell.invoke('plugins:upgrade', {
				marketplaceName: pending.marketplaceName,
				pluginName: pending.pluginName,
				scope: pending.scope,
			})) as { ok?: boolean; error?: string };
			if (!result?.ok) {
				setToastText('error', result?.error || t('settings.plugins.operationFailed'));
				return;
			}
			setUpgradePreview(null);
			setToastText('success', t('settings.plugins.upgradeDone'));
			await loadState();
		} catch (error) {
			setToastText('error', error instanceof Error ? error.message : t('settings.plugins.operationFailed'));
		} finally {
			setUpgradeBusy(false);
		}
	}, [loadState, setToastText, shell, t, upgradePreview]);

	const handleToggleEnabled = useCallback(
		async (installDir: string, enabled: boolean) => {
			// info 登录入口引导（官方设置分区语义：插件的登录/账号配置在其 settings.section 分区页）：
			//      启用带客户端设置页的插件后提示去哪里登录，消除「装完不知道在哪配置」的盲区
			const target = (state?.installed ?? []).find((plugin) => plugin.installDir === installDir);
			const hintName = target?.displayName;
			const showLoginGuide = enabled && target !== undefined && hasClientSettingsPage(target);
			await invokePluginAction(
				`toggle:${installDir}`,
				'plugins:setEnabled',
				{ installDir, enabled },
				showLoginGuide
					? t('settings.plugins.loginGuide', { name: hintName })
					: enabled
						? t('settings.plugins.pluginEnabled')
						: t('settings.plugins.pluginDisabled')
			);
		},
		[hasClientSettingsPage, invokePluginAction, state, t]
	);

	// info 打开 bundle patch 行级开关弹窗（无 patch 层的插件提示空集）
	const handleOpenBundleRows = useCallback(
		async (installDir: string, pluginName: string) => {
			if (!shell) {
				return;
			}
			try {
				const result = (await shell.invoke('plugins:listBundleRows', { installDir })) as {
					ok?: boolean;
					error?: string;
					rows?: PluginBundleRowRow[];
				};
				if (!result?.ok) {
					setToastText('error', result?.error || t('settings.plugins.operationFailed'));
					return;
				}
				const rows = Array.isArray(result.rows) ? result.rows : [];
				if (rows.length === 0) {
					setToastText('info', t('settings.plugins.bundleRowsEmpty'));
					return;
				}
				setBundleRows(rows);
				setBundleRowsTarget({ installDir, pluginName });
			} catch (error) {
				setToastText('error', error instanceof Error ? error.message : t('settings.plugins.operationFailed'));
			}
		},
		[shell, setToastText, t]
	);

	// info 改写行级开关（主进程写入 disabled 后热重载生效，返回新行视图刷新列表）
	const handleToggleBundleRow = useCallback(
		async (installDir: string, rowId: string, disabled: boolean) => {
			if (!shell) {
				return;
			}
			setBundleRowsBusyId(rowId);
			try {
				const result = (await shell.invoke('plugins:setBundleRowDisabled', { installDir, rowId, disabled })) as {
					ok?: boolean;
					error?: string;
					rows?: PluginBundleRowRow[];
				};
				if (!result?.ok) {
					setToastText('error', result?.error || t('settings.plugins.operationFailed'));
					return;
				}
				setBundleRows(Array.isArray(result.rows) ? result.rows : []);
				setToastText('success', t('settings.plugins.bundleRowToggled'));
				await loadState();
			} catch (error) {
				setToastText('error', error instanceof Error ? error.message : t('settings.plugins.operationFailed'));
			} finally {
				setBundleRowsBusyId(null);
			}
		},
		[shell, setToastText, t, loadState]
	);

	const handleUninstall = useCallback(
		async (installDir: string, pluginName: string) => {
			if (!shell) {
				return;
			}
			// info 卸载前 dry-run：与真实卸载共用引用保护判定，提前告知目录是否保留
			let wouldDelete = true;
			try {
				const preview = (await shell.invoke('plugins:previewUninstall', { installDir })) as {
					ok?: boolean;
					error?: string;
					wouldDelete?: boolean;
				};
				if (!preview?.ok) {
					setToastText('error', preview?.error || t('settings.plugins.operationFailed'));
					return;
				}
				wouldDelete = preview.wouldDelete !== false;
			} catch (error) {
				setToastText('error', error instanceof Error ? error.message : t('settings.plugins.operationFailed'));
				return;
			}
			// info 统一确认框（挂窗口根容器），确认后按钮自动进入 loading
			settingsOverlayConfirm({
				title: t('settings.plugins.uninstallPluginTitle'),
				content: wouldDelete
					? t('settings.plugins.confirmUninstallPlugin', { name: pluginName })
					: t('settings.plugins.uninstallKeptHint', { name: pluginName }),
				okText: t('common.confirm'),
				cancelText: t('common.cancel'),
				danger: true,
				onOk: async () => {
					await invokePluginAction(
						`uninstall:${installDir}`,
						'plugins:uninstall',
						{ installDir },
						t('settings.plugins.pluginUninstalled')
					);
				},
			});
		},
		[invokePluginAction, shell, setToastText, t]
	);

	const handlePickUserDirectory = useCallback(async () => {
		if (!shell) {
			return;
		}
		setBusyKey('pick-user-dir');
		try {
			const picked = (await shell.invoke('plugins:pickUserDirectory')) as { ok?: boolean; path?: string };
			if (!picked?.ok || !picked.path) {
				return;
			}
			await invokePluginAction(
				'set-user-dir',
				'plugins:setUserDirectory',
				{ path: picked.path },
				t('settings.plugins.userDirectoryUpdated')
			);
		} finally {
			setBusyKey(null);
		}
	}, [invokePluginAction, shell, t]);

	const handleResetUserDirectory = useCallback(async () => {
		await invokePluginAction(
			'reset-user-dir',
			'plugins:setUserDirectory',
			{ reset: true },
			t('settings.plugins.userDirectoryReset')
		);
	}, [invokePluginAction, t]);

	const revealPath = useCallback(
		(targetPath: string) => {
			if (!shell || !targetPath.trim()) {
				return;
			}
			void shell.invoke('shell:revealAbsolutePath', targetPath.trim());
		},
		[shell]
	);

	if (!shell) {
		return (
			<div className="ref-settings-panel ref-settings-panel--plugins">
				<p className="ref-settings-lead">{t('settings.plugins.shellUnavailable')}</p>
			</div>
		);
	}

	if (loading && !state) {
		return (
			<div className="ref-settings-panel ref-settings-panel--plugins">
				<p className="ref-settings-proxy-hint">{t('common.loading')}</p>
			</div>
		);
	}

	// info 官方 Plugin Manager 行配置视图：面板内状态切换（非弹窗），面包屑返回插件列表。
	//      展现形式保持一致官方 RowDetail（标题区 + summary/page detailSections），仅颜色随 IDE 主题。
	if (rowConfigTarget) {
		return (
			<div className="ref-settings-panel ref-settings-panel--plugins">
				<DshRowConfigView
					shell={shell}
					pluginId={rowConfigTarget.pluginId}
					pluginName={rowConfigTarget.pluginName}
					rowId={rowConfigTarget.rowId}
					description={rowConfigTarget.description ?? undefined}
					onBack={() => setRowConfigTarget(null)}
				/>
			</div>
		);
	}

	return (
		<div className="ref-settings-panel ref-settings-panel--plugins">
			<p className="ref-settings-lead">{t('settings.plugins.lead')}</p>

			<PluginAutoUpdateCard shell={shell} onApplied={() => void loadState()} />

			<section className="ref-settings-agent-section">
				<div className="ref-settings-agent-section-head">
					<div className="ref-settings-agent-section-head ref-settings-agent-section-head--wrap">
						<h2 className="ref-settings-agent-section-title">{t('settings.plugins.installedTitle')}</h2>
					</div>
				</div>
				<p className="ref-settings-agent-section-desc">{t('settings.plugins.installedDesc')}</p>

				<div className="ref-settings-plugins-root-grid">
					<div className="ref-settings-agent-card ref-settings-plugins-root-card">
						<div className="ref-settings-plugins-root-head">
							<div className="ref-settings-plugins-root-copy">
								<div className="ref-settings-plugins-root-title-row">
									<div className="ref-settings-agent-card-title">{t('settings.plugins.userScope')}</div>
									<Badge
										text={
											state?.userPluginsRootCustomized
												? t('settings.plugins.userDirectoryCustom')
												: t('settings.plugins.userDirectoryDefault')
										}
									/>
								</div>
								<p className="ref-settings-agent-card-desc">
									{state?.userPluginsRootCustomized
										? t('settings.plugins.userDirectoryCustomDesc')
										: t('settings.plugins.userDirectoryDefaultDesc')}
								</p>
								<div className="ref-settings-plugins-path-block">{state?.userPluginsRoot ?? ''}</div>
							</div>
							<div className="ref-settings-plugins-root-actions">
								<button
									type="button"
									className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
									onClick={() => void handlePickUserDirectory()}
									disabled={busyKey === 'pick-user-dir' || busyKey === 'set-user-dir'}
								>
									<IconFolderPlus />
									<span>{t('settings.plugins.chooseUserDirectory')}</span>
								</button>
								<button
									type="button"
									className="ref-settings-agent-new-btn"
									onClick={() => revealPath(state?.userPluginsRoot ?? '')}
								>
									<IconFolder />
									<span>{t('settings.plugins.reveal')}</span>
								</button>
								<button
									type="button"
									className="ref-settings-agent-new-btn"
									onClick={() => void handleResetUserDirectory()}
									disabled={!state?.userPluginsRootCustomized || busyKey === 'reset-user-dir'}
								>
									<IconRefresh />
									<span>{t('settings.plugins.resetUserDirectory')}</span>
								</button>
							</div>
						</div>
					</div>
					<div className="ref-settings-agent-card ref-settings-plugins-root-card">
						<div className="ref-settings-plugins-root-head">
							<div className="ref-settings-plugins-root-copy">
								<div className="ref-settings-agent-card-title">{t('settings.plugins.projectScope')}</div>
								<p className="ref-settings-agent-card-desc">
									{state?.projectPluginsRoot ?? t('settings.plugins.projectScopeUnavailable')}
								</p>
								{state?.projectPluginsRoot ? (
									<div className="ref-settings-plugins-path-block">{state.projectPluginsRoot}</div>
								) : null}
							</div>
							<button
								type="button"
								className="ref-settings-agent-new-btn"
								onClick={() => revealPath(state?.projectPluginsRoot ?? '')}
								disabled={!state?.projectPluginsRoot}
							>
								<IconFolder />
								<span>{t('settings.plugins.reveal')}</span>
							</button>
						</div>
					</div>
				</div>

				{(state?.caseConflicts.length ?? 0) > 0 ? (
					<div className="ref-settings-plugins-inline-error">
						<strong>{t('settings.plugins.caseConflict.title')}</strong>
						{(state?.caseConflicts ?? []).map((conflict) => (
							<p key={`${conflict.scope}:${conflict.root}:${conflict.key}`} className="ref-settings-agent-card-desc">
								{t('settings.plugins.caseConflict.entry', { names: conflict.names.join(' / ') })}
								{' · '}
								{conflict.root}
							</p>
						))}
						<p className="ref-settings-agent-card-desc">{t('settings.plugins.caseConflict.suggestion')}</p>
					</div>
				) : null}
				<div className="ref-settings-plugins-marketplace-list">
					{installedPlugins.length === 0 ? (
						<div className="ref-settings-plugins-empty">{t('settings.plugins.installedEmpty')}</div>
					) : null}
					{installedPlugins.map((plugin) => {
						const runtime = runtimeByInstallDir.get(plugin.installDir);
						const sectionIcon = renderSectionIcon(plugin.pluginName);
						const hasSettingsPage = hasClientSettingsPage(plugin);
						return (
						<div key={plugin.id} className="ref-settings-agent-card ref-settings-plugins-marketplace-card">
							<div className="ref-settings-plugins-marketplace-top">
								<div className="ref-settings-plugins-marketplace-summary">
									<div className="ref-settings-plugins-marketplace-title-row">
										{sectionIcon ? (
											<span
												className="ref-settings-plugins-section-icon"
												style={{ display: 'inline-flex', verticalAlign: '-3px' }}
											>
												{sectionIcon}
											</span>
										) : null}
										<strong className="ref-settings-agent-card-title">{plugin.displayName}</strong>
										{plugin.version ? <Badge text={`v${plugin.version}`} /> : null}
										<Badge
											text={plugin.enabled ? t('settings.plugins.enabled') : t('settings.plugins.disabled')}
											tone={plugin.enabled ? 'success' : 'warn'}
										/>
									</div>
									<p className="ref-settings-agent-card-desc">
										{plugin.description || t('settings.plugins.noDescription')}
									</p>
									<div className="ref-settings-plugins-badge-row">
										<Badge text={t(`settings.plugins.scopeShort.${plugin.scope}`)} />
										{plugin.marketplaceName ? <Badge text={plugin.marketplaceName} /> : null}
										<Badge text={t(`settings.plugins.installedSourceKind.${plugin.sourceKind}`)} />
										<PluginFeatureBadges summary={runtime?.featureSummary ?? null} />
										{runtime && runtime.skills > 0 ? (
											<Badge text={t('settings.plugins.runtimeSkills', { count: String(runtime.skills) })} />
										) : null}
										{runtime && runtime.commands > 0 ? (
											<Badge text={t('settings.plugins.runtimeCommands', { count: String(runtime.commands) })} />
										) : null}
										{runtime && runtime.mcpServers > 0 ? (
											<Badge text={t('settings.plugins.runtimeMcp', { count: String(runtime.mcpServers) })} />
										) : null}
									</div>
									{runtime && (runtime.skills > 0 || runtime.commands > 0 || runtime.mcpServers > 0) ? (
										<p className="ref-settings-proxy-hint ref-settings-b1a-hint-top10">
											{t('settings.plugins.runtimeReadyDesc')}
										</p>
									) : null}
									{runtime && runtime.skillSlugs.length > 0 ? (
										<div className="ref-settings-plugins-runtime-list">
											<p className="ref-settings-agent-card-desc ref-settings-plugins-runtime-label">
												{t('settings.plugins.runtimeSkillInvokeLabel')}
											</p>
											<div className="ref-settings-plugins-badge-row">
												{runtime.skillSlugs.map((slug) => (
													<Badge key={`${plugin.installDir}:${slug}`} text={`./${slug}`} />
												))}
											</div>
										</div>
									) : null}
								</div>
								<div className="ref-settings-plugins-marketplace-toolbar">
									<button
										type="button"
										className="ref-settings-plugins-marketplace-action-btn"
										onClick={() => revealPath(plugin.installDir)}
										title={t('settings.plugins.reveal')}
									>
										<IconFolder />
										<span>{t('settings.plugins.reveal')}</span>
									</button>
									<button
										type="button"
										className="ref-settings-plugins-marketplace-action-btn"
										onClick={() => void handleToggleEnabled(plugin.installDir, !plugin.enabled)}
										disabled={busyKey === `toggle:${plugin.installDir}`}
										title={plugin.enabled ? t('settings.plugins.disable') : t('settings.plugins.enable')}
									>
										<span>{plugin.enabled ? t('settings.plugins.disable') : t('settings.plugins.enable')}</span>
									</button>
									<button
										type="button"
										className={`ref-settings-plugins-marketplace-action-btn${hasSettingsPage ? ' ref-settings-plugins-marketplace-action-btn--primary' : ''}`}
										onClick={() => {
											// info 官方 plugins.row.config 语义：包内有行配置视图注册时点配置进该视图，
											//      否则回落 Schemastery schema 弹窗（自有格式插件）
											const pluginId = `${plugin.scope}:${plugin.installDir.replace(/\\/g, '/')}`;
											if (countRowConfigContributions(pluginId) > 0) {
												setRowConfigTarget({
													pluginId,
													pluginName: plugin.displayName,
													rowId: plugin.pluginName,
													description: plugin.description,
												});
											} else {
												setConfigTarget({
													installDir: plugin.installDir,
													pluginName: plugin.displayName,
													// info 贡献键随行携带：配置弹窗的详情槽位（官方 settings.section 分区页）
													//      按注册归属过滤，登录/账号设置页不再混入其他插件
													pluginId,
												});
											}
										}}
										title={hasSettingsPage ? t('settings.plugins.config.openLoginTitle') : t('settings.plugins.config.open')}
									>
										<IconSettings />
										<span>{hasSettingsPage ? t('settings.plugins.config.openLogin') : t('settings.plugins.config.open')}</span>
									</button>
									<button
										type="button"
										className="ref-settings-plugins-marketplace-action-btn"
										onClick={() => void handleOpenBundleRows(plugin.installDir, plugin.displayName)}
										title={t('settings.plugins.bundleRowsTitle')}
									>
										<IconPlug />
										<span>{t('settings.plugins.bundleRowsTitle')}</span>
									</button>
									<button
										type="button"
										className="ref-settings-plugins-marketplace-action-btn"
										onClick={() => setDoctorTarget({ installDir: plugin.installDir, pluginName: plugin.displayName })}
										title={t('settings.plugins.doctor.open')}
									>
										<IconStethoscope />
										<span>{t('settings.plugins.doctor.open')}</span>
									</button>
									{plugin.marketplaceName ? (
										<button
											type="button"
											className="ref-settings-plugins-marketplace-action-btn"
											onClick={() =>
												void handlePreviewUpgrade(
													plugin.marketplaceName ?? '',
													plugin.pluginName,
													plugin.scope
												)
											}
											disabled={
												busyKey === `upgrade-preview:${plugin.marketplaceName}:${plugin.pluginName}:${plugin.scope}`
											}
											title={t('settings.plugins.upgrade')}
										>
											<IconRefresh />
											<span>{t('settings.plugins.upgrade')}</span>
										</button>
									) : null}
									<button
										type="button"
										className="ref-settings-plugins-marketplace-action-btn"
										onClick={() => void handleUninstall(plugin.installDir, plugin.displayName)}
										disabled={busyKey === `uninstall:${plugin.installDir}`}
										title={t('settings.plugins.uninstall')}
									>
										<IconTrash />
										<span>{t('settings.plugins.uninstall')}</span>
									</button>
								</div>
							</div>
							<div className="ref-settings-plugins-marketplace-body">
								<div className="ref-settings-plugins-path-block">{plugin.installDir}</div>
							</div>
						</div>
						);
					})}
				</div>
			</section>

			{toast ? (
				<div
					key={toast.key}
					className={`ref-settings-plugins-toast ref-settings-plugins-toast--${toast.kind}${toast.visible ? ' is-visible' : ''}`}
					role={toast.kind === 'error' ? 'alert' : 'status'}
					aria-live="polite"
				>
					{toast.text}
				</div>
			) : null}

			<PluginUpgradePreviewModal
				open={upgradePreview != null}
				pluginName={upgradePreview?.pluginName ?? ''}
				rows={upgradePreview?.rows ?? []}
				busy={upgradeBusy}
				onConfirm={() => void handleConfirmUpgrade()}
				onCancel={() => {
					if (!upgradeBusy) {
						setUpgradePreview(null);
					}
				}}
			/>
			{/* 插件配置弹窗：字段由插件 Config schema 投影，保存后热更 */}
			<PluginConfigModal
				shell={shell}
				installDir={configTarget?.installDir ?? null}
				pluginName={configTarget?.pluginName ?? ''}
				pluginId={configTarget?.pluginId ?? null}
				onSaved={() => void loadState()}
				onClose={() => setConfigTarget(null)}
			/>

			{/* 插件诊断弹窗：四类证据（清单/依赖服务/环境前置/激活态）只读展示 */}
			<PluginDoctorModal
				shell={shell}
				installDir={doctorTarget?.installDir ?? null}
				pluginName={doctorTarget?.pluginName ?? ''}
				onClose={() => setDoctorTarget(null)}
			/>

			{/* bundle patch 行级开关弹窗：官方 override 行语义（写入 disabled 即热重载生效） */}
			<PluginBundleRowsModal
				open={bundleRowsTarget != null}
				pluginName={bundleRowsTarget?.pluginName ?? ''}
				rows={bundleRows}
				busyRowId={bundleRowsBusyId}
				onToggle={(rowId, disabled) =>
					void handleToggleBundleRow(bundleRowsTarget?.installDir ?? '', rowId, disabled)
				}
				onClose={() => setBundleRowsTarget(null)}
			/>

			{/* 危险操作确认：vite 侧统一为 settingsOverlayConfirm（挂窗口根容器），不再使用 EditorThemeModal */}
		</div>
	);
}
