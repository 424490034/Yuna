import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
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
import { derivePluginSupportLevel, type PluginSupportLevel } from './plugins/pluginSupportLevel';
import { summarizePluginFeatures, type PluginFeatureSummary } from './plugins/pluginFeatureSummary';
import {
  DshRowConfigView,
  countRowConfigContributions,
} from './plugins/DshRowConfigView';
import { pluginSlotRegistry, resolvePluginSlotTitle } from '../../extensions/pluginSlotsCore';
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { DshOfficialItemsSection } from './plugins/DshOfficialItemsSection';
import type { PluginSlotContext } from '../../extensions/pluginSlotsCore';
import { buildBundleDetailOwner, buildRowDetailOwner } from '../../utils/pluginDetailSubject';
import type { PluginDetailOwnerProps } from '../../types/pluginDetailTypes';
import { invokeRevealAbsolutePath, resolveRevealErrorText } from './utils/revealAbsolutePath';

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

function Badge({
	text,
	tone = 'default',
	title,
}: {
	text: string;
	tone?: 'default' | 'success' | 'warn' | 'danger';
	title?: string;
}) {
	return (
		<span className={`ref-settings-plugins-badge ref-settings-plugins-badge--${tone}`} title={title}>
			{text}
		</span>
	);
}

export function SettingsPluginsPanel({ shell }: Props) {
	const { t } = useI18n();
	// info 插件面板槽位上下文（官方 plugins.detail.badge 等非会话槽共用；引用稳定）
	const pluginsPanelSlotContext = useMemo<PluginSlotContext>(
		() => ({
			threadId: null,
			workspaceRoot: null,
			activeWorkflowId: null,
			t,
		}),
		[t],
	);
	const [state, setState] = useState<PluginPanelState | null>(null);
	const [runtimeState, setRuntimeState] = useState<PluginRuntimeState | null>(null);
	// info 每插件支持级别（来自 plugins:doctor 诊断报告；不阻塞列表渲染）
	const [supportByInstallDir, setSupportByInstallDir] = useState<Record<string, PluginSupportLevel>>({});
	const [loading, setLoading] = useState(true);
	const [busyKey, setBusyKey] = useState<string | null>(null);
	// info 定位目录请求键（与插件管理动作分离，避免互相覆盖 loading/禁用状态）
	const [revealBusyKey, setRevealBusyKey] = useState<string | null>(null);
	// info 定位目录进行中键集合：同一目标请求完成前拦截重复触发
	const revealInFlightRef = useRef<Set<string>>(new Set());
	// info 面板动作进行中键：同步拦截同一 tick 内的连续触发（busyKey 状态更新异步，无法拦住二连点）
	const actionInFlightRef = useRef<string | null>(null);
	const [toast, setToast] = useState<ToastState>(null);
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
		/** 详情槽位 owner（官方 PluginDetailProps {subject}） */
		detailOwner?: PluginDetailOwnerProps;
	} | null>(null);
	// info DSH 行配置视图目标（官方 plugins.row.config 槽：包内有注册时点配置切到该视图，null 表示关闭）
	const [rowConfigTarget, setRowConfigTarget] = useState<{
		pluginId: string;
		pluginName: string;
		rowId: string;
		description: string | null;
		/** 插件安装目录（任务模型设置定位本 bundle 启用行） */
		installDir: string;
		/** 详情槽位 owner（官方 PluginDetailProps {subject: row 主体}） */
		detailOwner?: PluginDetailOwnerProps;
	} | null>(null);
	// info 插件诊断弹窗目标（null 表示关闭）
	const [doctorTarget, setDoctorTarget] = useState<{ installDir: string; pluginName: string } | null>(null);
	// info bundle patch 行级开关弹窗（null 表示关闭；行视图来自 plugins:listBundleRows）
	const [bundleRowsTarget, setBundleRowsTarget] = useState<{ installDir: string; pluginName: string } | null>(null);
	const [bundleRows, setBundleRows] = useState<PluginBundleRowRow[]>([]);
	const [bundleRowsBusyId, setBundleRowsBusyId] = useState<string | null>(null);
	// info 行级开关进行中标记：同步拦截同一行连续点击
	const bundleRowsInFlightRef = useRef(false);
	const toastTimerRef = useRef<number | null>(null);
	const toastExitTimerRef = useRef<number | null>(null);

	// info 插件客户端槽位装配已移交全局挂载点 PluginSlotActivatorMount（避免双挂载互踩回收）
	// info 订阅槽位注册表版本：插件异步激活注册 rowConfig 贡献后，配置入口与切页视图自动刷新
	const slotVersion = useSyncExternalStore(
		pluginSlotRegistry.subscribe,
		pluginSlotRegistry.getVersion,
		pluginSlotRegistry.getVersion,
	);

	// info 插件贡献 tab（官方 plugins.tab 槽位，如 dsh-market 的「发现」页）：
	//      贡献按插件去重，tab 名取注册 meta.title（官方 label 经 locale 解析后的字符串）
	const pluginTabRegistrations = useMemo(
		() => {
			// info 版本号为缓存键：槽位注册表变更后重读贡献（列表本体不读版本值）
			void slotVersion;
			return pluginSlotRegistry.list('settings.plugins.tab');
		},
		[slotVersion],
	);
	const pluginTabs = useMemo(() => {
		// info 语言切换后 t 引用变化：插件 tab 名（label thunk）按新语言重译
		void t;
		const tabs = new Map<string, string>();
		for (const registration of pluginTabRegistrations) {
			if (tabs.has(registration.pluginId)) {
				continue;
			}
			const title =
				resolvePluginSlotTitle(registration.meta)?.trim() || registration.pluginId;
			tabs.set(registration.pluginId, title);
		}
		return [...tabs.entries()].map(([id, title]) => ({ id, title }));
	}, [pluginTabRegistrations, t]);
	// info 激活 tab：缺省宿主「已安装」视图；无贡献时 tab 条不渲染，面板与原状一致
	const [activePluginTab, setActivePluginTab] = useState<string>('installed');
	useEffect(() => {
		if (activePluginTab !== 'installed' && !pluginTabs.some((tab) => tab.id === activePluginTab)) {
			setActivePluginTab('installed');
		}
	}, [activePluginTab, pluginTabs]);

	// info 贡献 tab 正文槽位上下文：不绑定具体会话，与插件详情槽位口径一致
	const pluginTabSlotContext = useMemo(
		() => ({ threadId: null, workspaceRoot: null, activeWorkflowId: null, t }),
		[t],
	);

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

	// info 拉取每个已装插件的诊断报告并推导支持级别（失败静默跳过，不影响列表）
	useEffect(() => {
		if (!shell || installedPlugins.length === 0) {
			setSupportByInstallDir({});
			return;
		}
		let cancelled = false;
		void (async () => {
			const entries = await Promise.all(
				installedPlugins.map(async (plugin) => {
					try {
						const res = (await shell.invoke('plugins:doctor', { installDir: plugin.installDir })) as {
							ok?: boolean;
							report?: { checks?: Array<{ id?: unknown; severity?: unknown }> };
						};
						const checks = res?.report?.checks;
						if (!res?.ok || !Array.isArray(checks)) return null;
						const level = derivePluginSupportLevel(
							checks.map((item) => ({
								id: typeof item.id === 'string' ? item.id : '',
								severity: item.severity === 'error' ? 'error' : item.severity === 'warn' ? 'warn' : 'ok',
							}))
						);
						return [plugin.installDir, level] as const;
					} catch {
						return null;
					}
				})
			);
			if (cancelled) return;
			const next: Record<string, PluginSupportLevel> = {};
			for (const entry of entries) {
				if (entry) next[entry[0]] = entry[1];
			}
			setSupportByInstallDir(next);
		})();
		return () => {
			cancelled = true;
		};
	}, [installedPlugins, shell]);
	// info 插件卡详情 owner 映射（官方 plugins.detail.badge 槽 owner PluginDetailProps）：按插件缓存稳定引用
	const detailOwnerByPluginId = useMemo(() => {
		const map = new Map<string, PluginDetailOwnerProps>();
		for (const plugin of installedPlugins) {
			const pluginId = `${plugin.scope}:${plugin.installDir.replace(/\\/g, '/')}`;
			map.set(
				pluginId,
				buildBundleDetailOwner({
					pluginName: plugin.pluginName,
					version: plugin.version,
					enabled: plugin.enabled,
				})
			);
		}
		return map;
	}, [installedPlugins]);

	// info 插件设置分区（官方 settings.section）是设置对话框的导航分区，
	//      由 SettingsPageContent 侧栏直接呈现；本面板只负责插件管理与配置字段。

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
			if (!shell || actionInFlightRef.current !== null) {
				return false;
			}
			actionInFlightRef.current = busy;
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
				actionInFlightRef.current = null;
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
			await invokePluginAction(
				`toggle:${installDir}`,
				'plugins:setEnabled',
				{ installDir, enabled },
				enabled ? t('settings.plugins.pluginEnabled') : t('settings.plugins.pluginDisabled')
			);
		},
		[invokePluginAction, t]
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
			if (!shell || bundleRowsInFlightRef.current) {
				return;
			}
			bundleRowsInFlightRef.current = true;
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
				bundleRowsInFlightRef.current = false;
				setBundleRowsBusyId(null);
			}
		},
		[shell, setToastText, t, loadState]
	);

	const handleUninstall = useCallback(
		async (installDir: string, pluginName: string) => {
			if (!shell || actionInFlightRef.current !== null) {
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

	// info 在系统文件管理器中定位目录：按目标键防重复点击并在失败时显式提示
	const revealPath = useCallback(
		async (busy: string, targetPath: string) => {
			if (!shell || revealInFlightRef.current.has(busy)) {
				return;
			}
			if (!targetPath.trim()) {
				setToastText('error', t('settings.revealInvalidPath'));
				return;
			}
			revealInFlightRef.current.add(busy);
			setRevealBusyKey(busy);
			try {
				const outcome = await invokeRevealAbsolutePath(shell, targetPath);
				if (!outcome.ok) {
					setToastText('error', resolveRevealErrorText(t, outcome.error));
				}
			} finally {
				revealInFlightRef.current.delete(busy);
				setRevealBusyKey((current) => (current === busy ? null : current));
			}
		},
		[shell, setToastText, t]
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
					installDir={rowConfigTarget.installDir}
					detailOwner={rowConfigTarget.detailOwner}
					onBack={() => setRowConfigTarget(null)}
				/>
			</div>
		);
	}

	return (
		<div className="ref-settings-panel ref-settings-panel--plugins">
			<p className="ref-settings-lead">{t('settings.plugins.lead')}</p>

			{/* info 插件贡献 tab 条（官方 plugins.tab 槽位）：无贡献时不渲染，UI 与原状一致 */}
			{pluginTabs.length > 0 ? (
				<div className="ref-settings-plugins-tabs" role="tablist">
					<button
						type="button"
						className={`ref-settings-plugins-tab-btn${activePluginTab === 'installed' ? ' is-active' : ''}`}
						role="tab"
						aria-selected={activePluginTab === 'installed'}
						onClick={() => setActivePluginTab('installed')}
					>
						{t('settings.plugins.installedTitle')}
					</button>
					{pluginTabs.map((tab) => (
						<button
							key={tab.id}
							type="button"
							className={`ref-settings-plugins-tab-btn${activePluginTab === tab.id ? ' is-active' : ''}`}
							role="tab"
							aria-selected={activePluginTab === tab.id}
							onClick={() => setActivePluginTab(tab.id)}
						>
							<PluginSlotOutlet
								slotId="settings.plugins.sectionIcon"
								context={pluginTabSlotContext}
								pluginId={tab.id}
								entryKey={tab.id}
							/>
							<span>{tab.title}</span>
						</button>
					))}
				</div>
			) : null}

			{activePluginTab === 'installed' ? (
			<>
			<PluginAutoUpdateCard shell={shell} onApplied={() => void loadState()} />

			<section className="ref-settings-agent-section">
				<div className="ref-settings-agent-section-head">
					<div className="ref-settings-agent-section-head ref-settings-agent-section-head--wrap">
						<h2 className="ref-settings-agent-section-title">{t('settings.plugins.installedTitle')}</h2>
						{/* info 强制重扫清单（官方 discovery rescan 语义）：仅刷新列表，不触发热重载 */}
						<button
							type="button"
							className="ref-settings-agent-new-btn"
							onClick={() => void invokePluginAction('refresh-discovery', 'plugins:refresh', {}, t('settings.plugins.refreshDone'))}
							disabled={busyKey !== null}
							aria-busy={busyKey === 'refresh-discovery'}
							title={t('settings.plugins.rescanManifest')}
							aria-label={t('settings.plugins.rescanManifest')}
						>
							<IconRefresh />
							<span>{busyKey === 'refresh-discovery' ? t('common.loading') : t('settings.plugins.rescanManifest')}</span>
						</button>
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
									onClick={() => void revealPath('reveal:user-root', state?.userPluginsRoot ?? '')}
									disabled={revealBusyKey !== null}
									aria-busy={revealBusyKey === 'reveal:user-root'}
									aria-label={t('settings.plugins.reveal')}
								>
									<IconFolder />
									<span>
										{revealBusyKey === 'reveal:user-root'
											? t('common.loading')
											: t('settings.plugins.reveal')}
									</span>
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
								onClick={() => void revealPath('reveal:project-root', state?.projectPluginsRoot ?? '')}
								disabled={!state?.projectPluginsRoot || revealBusyKey !== null}
								aria-busy={revealBusyKey === 'reveal:project-root'}
								aria-label={t('settings.plugins.reveal')}
							>
								<IconFolder />
								<span>
									{revealBusyKey === 'reveal:project-root'
										? t('common.loading')
										: t('settings.plugins.reveal')}
								</span>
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
						const activationFailed = Boolean(plugin.activationError);
						return (
						<div key={plugin.id} className="ref-settings-agent-card ref-settings-plugins-marketplace-card">
							<div className="ref-settings-plugins-marketplace-top">
								<div className="ref-settings-plugins-marketplace-summary">
									<div className="ref-settings-plugins-marketplace-title-row">
										<strong className="ref-settings-agent-card-title">{plugin.displayName}</strong>
										{plugin.version ? <Badge text={`v${plugin.version}`} /> : null}
										<Badge
											text={
												activationFailed
													? t('settings.plugins.activationFailed')
													: plugin.enabled
														? t('settings.plugins.enabled')
														: t('settings.plugins.disabled')
											}
											tone={activationFailed ? 'danger' : plugin.enabled ? 'success' : 'warn'}
											title={activationFailed ? plugin.activationError ?? undefined : undefined}
										/>
										{!activationFailed && supportByInstallDir[plugin.installDir] ? (
											<Badge
												text={t(`settings.plugins.supportLevel.${supportByInstallDir[plugin.installDir]}`)}
												tone={
													supportByInstallDir[plugin.installDir] === 'full'
														? 'success'
														: supportByInstallDir[plugin.installDir] === 'unsupported'
															? 'danger'
															: 'warn'
												}
											/>
										) : null}
									</div>
									<p className="ref-settings-agent-card-desc">
										{plugin.description || t('settings.plugins.noDescription')}
									</p>
									{activationFailed ? (
										<p className="ref-settings-plugins-inline-error" role="alert">
											{plugin.activationError}
										</p>
									) : null}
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
										{/* info 官方 plugins.detail.badge 槽（第四轮 P1）：插件卡徽标行插件扩展面 */}
										<PluginSlotOutlet
											slotId="plugins.detail.badge"
											context={pluginsPanelSlotContext}
											pluginId={`${plugin.scope}:${plugin.installDir.replace(/\\/g, '/')}`}
											owner={detailOwnerByPluginId.get(
												`${plugin.scope}:${plugin.installDir.replace(/\\/g, '/')}`
											)}
										/>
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
										onClick={() => void revealPath(`reveal:plugin:${plugin.installDir}`, plugin.installDir)}
										disabled={revealBusyKey !== null}
										aria-busy={revealBusyKey === `reveal:plugin:${plugin.installDir}`}
										title={t('settings.plugins.reveal')}
										aria-label={t('settings.plugins.reveal')}
									>
										<IconFolder />
										<span>
											{revealBusyKey === `reveal:plugin:${plugin.installDir}`
												? t('common.loading')
												: t('settings.plugins.reveal')}
										</span>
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
										className="ref-settings-plugins-marketplace-action-btn"
										onClick={() => {
											// info 官方 plugins.row.config 语义：包内有行配置视图注册时点配置进该视图，
											//      否则回落 Schemastery schema 弹窗（自有格式插件）
											const pluginId = `${plugin.scope}:${plugin.installDir.replace(/\\/g, '/')}`;
											if (countRowConfigContributions(pluginId) > 0) {
												const rowRef = {
													rowId: plugin.pluginName,
													moduleName: plugin.pluginName,
													enabled: plugin.enabled,
												};
												setRowConfigTarget({
													pluginId,
													pluginName: plugin.displayName,
													rowId: plugin.pluginName,
													description: plugin.description,
													installDir: plugin.installDir,
													detailOwner: buildRowDetailOwner(
														{
															pluginName: plugin.pluginName,
															version: plugin.version,
															enabled: plugin.enabled,
															rows: [rowRef],
														},
														rowRef
													),
												});
											} else {
												setConfigTarget({
													installDir: plugin.installDir,
													pluginName: plugin.displayName,
													// info 贡献键随行携带：配置弹窗的详情槽位（官方 settings.section 分区页）
													//      按注册归属过滤，登录/账号设置页不再混入其他插件
													pluginId,
													detailOwner: buildBundleDetailOwner({
														pluginName: plugin.pluginName,
														version: plugin.version,
														enabled: plugin.enabled,
													}),
												});
											}
										}}
										title={t('settings.plugins.config.open')}
									>
										<IconSettings />
										<span>{t('settings.plugins.config.open')}</span>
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
			{/* info 官方 plugins.item 条目区（内置插件如 ui-cua 的设置卡片与详情） */}
			<DshOfficialItemsSection />
			</>
			) : (
				// info 贡献 tab 正文：仅渲染选中插件的注册贡献（如 dsh-market 发现页）
				<PluginSlotOutlet
					slotId="settings.plugins.tab"
					context={pluginTabSlotContext}
					pluginId={activePluginTab}
				/>
			)}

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
				detailOwner={configTarget?.detailOwner ?? null}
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
