/**
 * MarketPluginsTab — 市场页插件 tab。
 * 插件市场浏览/安装域 + 市场来源管理（添加/定位/刷新/移除，自生态页 SettingsPluginsPanel 迁入）。
 * 管理域（卸载/启停/路径 reveal/配置/诊断/Bundle 行开关）留在生态页 SettingsPluginsPanel。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PluginInstallScope, PluginPanelState } from '../../../types/pluginMarketplaceTypes';
import { useI18n } from '../../../i18n';
import { pluginSourceKindI18nKey } from '../../../utils/pluginSourceKind';
import { VoidSelect } from '../../common/VoidSelect';
import { PluginSlotOutlet } from '../../../extensions/PluginSlotOutlet';
import type { PluginSlotContext } from '../../../extensions/pluginSlotsCore';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';
import { MarketChips, MarketEmpty, MarketGrid, MarketGridCard, MarketGridSkeleton } from './MarketGridCard';
import type { MarketChipOption } from './MarketGridCard';
import { MarketFeaturedSection } from './MarketFeaturedSection';
import type { MarketPanelTabBaseProps } from './marketTabTypes';
import { PluginInstallProgressCard } from '../plugins/PluginInstallProgressCard';
import { usePluginInstallJob, type PluginInstallStartParams } from '../plugins/usePluginInstallJob';
import { invokeRevealAbsolutePath, resolveRevealErrorText } from '../utils/revealAbsolutePath';

type ShellApi = NonNullable<Window['yunaShell']>;

/** 组件入参 */
export interface MarketPluginsTabProps extends MarketPanelTabBaseProps {
	/** 平台 shell */
	shell: ShellApi | null;
	/** 工作区是否打开（project scope 门禁） */
	workspaceOpen: boolean;
	/** 拖拽预填目录路径（父级 drop 路由） */
	dropDir: string | null;
	/** 清空拖拽预填 */
	onClearDropDir: () => void;
}

/** 错误横幅文本（success 提示也复用，kind 区分） */
type BannerState = { kind: 'success' | 'error'; text: string } | null;

/** 徽标（样式与生态页插件面板一致） */
function Badge({ text, tone = 'default' }: { text: string; tone?: 'default' | 'success' | 'warn' }) {
	return <span className={`ref-settings-plugins-badge ref-settings-plugins-badge--${tone}`}>{text}</span>;
}

function IconFolder({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M3 7h6l2 2h10v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M3 7V5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v2" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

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


/** 插件市场 tab 组件 */
export function MarketPluginsTab({ shell, workspaceOpen, dropDir, onClearDropDir, localInstallSignal }: MarketPluginsTabProps) {
	const { t } = useI18n();
	// info 市场页槽位上下文（官方 plugins.add.actions 槽；非会话槽，引用稳定）
	const marketSlotContext = useMemo<PluginSlotContext>(
		() => ({
			threadId: null,
			workspaceRoot: null,
			activeWorkflowId: null,
			t,
		}),
		[t],
	);
	// info 面板状态（marketplace 清单）
	const [state, setState] = useState<PluginPanelState | null>(null);
	// info 首次加载中
	const [loading, setLoading] = useState(true);
	// info 请求进行中的动作键（per-item loading / 守卫）
	const [busyKey, setBusyKey] = useState<string | null>(null);
	// info 定位路径请求键（与市场动作 loading 分离，避免互相覆盖禁用状态）
	const [revealBusyKey, setRevealBusyKey] = useState<string | null>(null);
	// info 定位路径进行中键集合：同一目标请求完成前拦截重复触发
	const revealInFlightRef = useRef<Set<string>>(new Set());
	// info 市场动作同步 in-flight 键：拦截同一 tick 内的连续点击（busyKey 异步更新拦不住二连点）
	const marketActionInFlightRef = useRef<string | null>(null);
	// info 行内搜索
	const [search, setSearch] = useState('');
	// info 安装 scope
	const [installScope, setInstallScope] = useState<PluginInstallScope>('user');
	// info 筛选 chip（all / installed / marketplace 名）
	const [filter, setFilter] = useState('all');
	// info 错误/成功横幅
	const [banner, setBanner] = useState<BannerState>(null);
	// info 横幅自动消失定时器
	const bannerTimerRef = useRef<number | null>(null);
	// info 添加市场输入
	const [sourceInput, setSourceInput] = useState('');

	// info project scope 需要工作区
	useEffect(() => {
		if (!workspaceOpen && installScope === 'project') {
			setInstallScope('user');
		}
	}, [workspaceOpen, installScope]);

	// info 卸载时清横幅定时器
	useEffect(
		() => () => {
			if (bannerTimerRef.current) {
				window.clearTimeout(bannerTimerRef.current);
			}
		},
		[],
	);

	/** 显示横幅并自动消失（错误 4.2s / 成功 2.6s） */
	const showBanner = useCallback((kind: 'success' | 'error', text: string) => {
		setBanner({ kind, text });
		if (bannerTimerRef.current) {
			window.clearTimeout(bannerTimerRef.current);
		}
		bannerTimerRef.current = window.setTimeout(
			() => {
				bannerTimerRef.current = null;
				setBanner(null);
			},
			kind === 'error' ? 4200 : 2600,
		);
	}, []);

	/** 拉取市场状态（plugins:getState） */
	const loadState = useCallback(async () => {
		if (!shell) {
			setState(null);
			setLoading(false);
			return;
		}
		setLoading(true);
		try {
			const next = (await shell.invoke('plugins:getState')) as PluginPanelState;
			setState(next);
		} catch (error) {
			showBanner('error', error instanceof Error ? error.message : t('settings.plugins.loadFailed'));
		} finally {
			setLoading(false);
		}
	}, [shell, showBanner, t]);

	// info 安装任务（进度/取消/失败原因；成功后刷新市场状态）
	const installJob = usePluginInstallJob({
		shell,
		onSucceeded: () => {
			showBanner('success', t('settings.plugins.pluginInstalled'));
			void loadState();
		},
	});

	// info 安装前风险确认：插件代码将在主进程与渲染进程执行，用户确认后才发起安装任务
	const { start: startInstall, running: installRunning } = installJob;
	const confirmInstall = useCallback(
		(params: PluginInstallStartParams): void => {
			if (!shell || installRunning) {
				return;
			}
			settingsOverlayConfirm({
				title: t('settings.plugins.installTrustTitle'),
				content: t('settings.plugins.installTrustContent'),
				okText: t('settings.plugins.installTrustConfirm'),
				cancelText: t('common.cancel'),
				onOk: async () => {
					await startInstall(params);
				},
			});
		},
		[installRunning, shell, startInstall, t],
	);
	// info 稳定确认引用（供 effect 使用，避免依赖每次渲染变化的回调）
	const confirmInstallRef = useRef(confirmInstall);
	confirmInstallRef.current = confirmInstall;

	// info 市场来源管理（自生态页迁入）：通用动作 + 添加/单市场刷新/移除/定位
	const invokeMarketAction = useCallback(
		async (busy: string, channel: string, payload: Record<string, unknown>, successText?: string) => {
			if (!shell || marketActionInFlightRef.current !== null) {
				return false;
			}
			marketActionInFlightRef.current = busy;
			setBusyKey(busy);
			try {
				const result = (await shell.invoke(channel, payload)) as { ok?: boolean; error?: string };
				if (!result?.ok) {
					showBanner('error', result?.error || t('settings.plugins.operationFailed'));
					return false;
				}
				if (successText) {
					showBanner('success', successText);
				}
				await loadState();
				return true;
			} catch (error) {
				showBanner('error', error instanceof Error ? error.message : t('settings.plugins.operationFailed'));
				return false;
			} finally {
				marketActionInFlightRef.current = null;
				setBusyKey(null);
			}
		},
		[loadState, shell, showBanner, t],
	);

	/** 添加市场来源（支持 owner/repo、URL、本地目录路径） */
	const handleAddMarketplace = useCallback(async () => {
		if (busyKey === 'add-marketplace') {
			return;
		}
		const input = sourceInput.trim();
		if (!input) {
			showBanner('error', t('settings.plugins.emptySource'));
			return;
		}
		const ok = await invokeMarketAction(
			'add-marketplace',
			'plugins:addMarketplace',
			{ input },
			t('settings.plugins.marketplaceAdded'),
		);
		if (ok) {
			setSourceInput('');
		}
	}, [busyKey, invokeMarketAction, showBanner, sourceInput, t]);

	/** 刷新单个市场来源 */
	const handleRefreshMarketplace = useCallback(
		async (name: string) => {
			await invokeMarketAction(
				`refresh:${name}`,
				'plugins:refreshMarketplace',
				{ name },
				t('settings.plugins.marketplaceRefreshed'),
			);
		},
		[invokeMarketAction, t],
	);

	/** 移除市场来源（危险操作统一确认框） */
	const handleRemoveMarketplace = useCallback(
		async (name: string) => {
			settingsOverlayConfirm({
				title: t('settings.plugins.removeMarketplaceTitle'),
				content: t('settings.plugins.confirmRemoveMarketplace', { name }),
				okText: t('common.confirm'),
				cancelText: t('common.cancel'),
				danger: true,
				onOk: async () => {
					await invokeMarketAction(
						`remove:${name}`,
						'plugins:removeMarketplace',
						{ name },
						t('settings.plugins.marketplaceRemoved'),
					);
				},
			});
		},
		[invokeMarketAction, t],
	);

	/** 在系统文件管理器中展示路径（按目标键防重复点击，失败显式提示；同步 in-flight 标记拦住同一 tick 的二连点） */
	const revealPath = useCallback(
		async (busy: string, targetPath: string) => {
			if (!shell || revealInFlightRef.current.has(busy)) {
				return;
			}
			if (!targetPath.trim()) {
				showBanner('error', t('settings.revealInvalidPath'));
				return;
			}
			revealInFlightRef.current.add(busy);
			marketActionInFlightRef.current = busy;
			setRevealBusyKey(busy);
			try {
				const outcome = await invokeRevealAbsolutePath(shell, targetPath);
				if (!outcome.ok) {
					showBanner('error', resolveRevealErrorText(t, outcome.error));
				}
			} finally {
				revealInFlightRef.current.delete(busy);
				if (marketActionInFlightRef.current === busy) {
					marketActionInFlightRef.current = null;
				}
				setRevealBusyKey((current) => (current === busy ? null : current));
			}
		},
		[shell, showBanner, t],
	);

	// info 市场来源示例（owner/repo / URL / 本地目录）
	const sourceExamples = useMemo(
		() => ['anthropics/claude-code-plugins', 'https://example.com/marketplace.json', './plugins-marketplace'],
		[],
	);

	// info 挂载加载 + 订阅插件变更
	useEffect(() => {
		void loadState();
		if (!shell?.subscribePluginsChanged) {
			return;
		}
		return shell.subscribePluginsChanged(() => {
			void loadState();
		});
	}, [loadState, shell]);

	// info 挂载时幂等导入编码 CLI 已知市场源（有新增才提示刷新）
	useEffect(() => {
		let cancelled = false;
		const importCliMarkets = async () => {
			if (!shell) {
				return;
			}
			try {
				const result = (await shell.invoke('plugins:importCliMarketplaces')) as {
					imported?: Array<{ name: string }>;
				};
				const count = Array.isArray(result?.imported) ? result.imported.length : 0;
				if (!cancelled && count > 0) {
					showBanner('success', t('settings.plugins.cliImported', { count }));
					void loadState();
				}
			} catch {
				// info 导入失败静默：不影响面板正常加载
			}
		};
		void importCliMarkets();
		return () => {
			cancelled = true;
		};
	}, [loadState, showBanner, shell, t]);

	// info 父级 drop 路由：本地目录直装（等价 pickUserDirectory 拿到 path 后的流程）
	useEffect(() => {
		if (!dropDir || !shell) {
			return;
		}
		confirmInstallRef.current({ pluginName: dropDir, scope: 'user' });
		onClearDropDir();
	}, [dropDir, shell, onClearDropDir]);

	// info 页头「本地安装」按钮信号：目录选择器 → 直装
	useEffect(() => {
		if (localInstallSignal <= 0 || !shell) {
			return;
		}
		const pick = async () => {
			setBusyKey('pick-user-dir');
			try {
				const picked = (await shell.invoke('plugins:pickUserDirectory')) as {
					ok?: boolean;
					path?: string;
					canceled?: boolean;
				};
				if (!picked?.ok || !picked.path) {
					return;
				}
				confirmInstallRef.current({ pluginName: picked.path, scope: 'user' });
			} catch {
				// info 用户取消或通道失败：静默
			} finally {
				setBusyKey(null);
			}
		};
		void pick();
	}, [localInstallSignal, shell]);

	// info 行内搜索过滤（保留市场页快速定位能力）
	const query = search.trim().toLowerCase();

	// info 全部插件拍平（marketplace 名挂在条目上供筛选/安装）
	const entries = useMemo(() => {
		if (!state) {
			return [];
		}
		return state.marketplaces.flatMap((marketplace) =>
			marketplace.plugins.map((plugin) => ({ marketplace, plugin })),
		);
	}, [state]);

	// info chips 选项：全部 / 已安装 + 各 marketplace
	const chipOptions = useMemo<MarketChipOption[]>(() => {
		const names = [...new Set(entries.map((entry) => entry.marketplace.name))];
		return [
			{ value: 'all', label: t('market.chip.all') },
			{ value: 'installed', label: t('market.chip.installed') },
			...names.map((name) => ({ value: name, label: name })),
		];
	}, [entries, t]);

	// info 已装判定：当前 scope 已存在安装
	const isInstalled = useCallback(
		(pluginInstalls: Array<{ scope: PluginInstallScope }>) =>
			pluginInstalls.some((item) => item.scope === installScope),
		[installScope],
	);

	// info 筛选 + 搜索后的最终列表
	const filtered = useMemo(() => {
		return entries.filter((entry) => {
			const installed = isInstalled(entry.plugin.installs);
			if (filter === 'installed' && !installed) {
				return false;
			}
			if (filter !== 'all' && filter !== 'installed' && entry.marketplace.name !== filter) {
				return false;
			}
			if (!query) {
				return true;
			}
			const haystack =
				`${entry.plugin.name} ${entry.plugin.description ?? ''} ${entry.marketplace.name}`.toLowerCase();
			return haystack.includes(query);
		});
	}, [entries, filter, query, isInstalled]);

	// info 目录大小写冲突（Windows 大小写不敏感文件系统）
	const caseConflicts = useMemo(() => state?.caseConflicts ?? [], [state]);

	// info 空态文案：已安装筛选使用专属文案，其余维持市场空态
	const emptyText = useMemo(
		() =>
			filter === 'installed'
				? t('settings.plugins.installedEmpty')
				: t('settings.plugins.marketplacesEmpty'),
		[filter, t],
	);

	/** 安装插件（先风险确认；任务进度/取消/失败原因由进度卡片承担） */
	const handleInstall = useCallback(
		async (marketplaceName: string, pluginName: string) => {
			if (!shell || installRunning) {
				return;
			}
			confirmInstall({ marketplaceName, pluginName, scope: installScope });
		},
		[confirmInstall, installRunning, installScope, shell],
	);

	/** 刷新全部可刷新市场（plugins:refreshMarketplace 串行） */
	const handleRefreshAll = useCallback(async () => {
		if (!state || !shell || busyKey) {
			return;
		}
		const refreshable = state.marketplaces.filter((item) => item.canRefresh);
		if (refreshable.length === 0) {
			showBanner('error', t('settings.plugins.noRefreshableMarketplaces'));
			return;
		}
		setBusyKey('refresh-all');
		try {
			for (const marketplace of refreshable) {
				const result = (await shell.invoke('plugins:refreshMarketplace', { name: marketplace.name })) as {
					ok?: boolean;
					error?: string;
				};
				if (!result?.ok) {
					showBanner('error', result?.error || t('settings.plugins.operationFailed'));
					return;
				}
			}
			showBanner('success', t('settings.plugins.marketplaceRefreshedAll'));
			await loadState();
		} catch (error) {
			showBanner('error', error instanceof Error ? error.message : t('settings.plugins.operationFailed'));
		} finally {
			setBusyKey(null);
		}
	}, [state, shell, busyKey, showBanner, loadState, t]);

	return (
		<div className="ref-settings-agent-import-box">
			<div className="ref-market-tabbar">
				<div className="ref-market-tabs">
					<input
						type="text"
						className="ref-market-search"
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						placeholder={t('market.searchPh.plugins')}
						spellCheck={false}
					/>
				</div>
				<div className="ref-market-header-actions">
					<button
						type="button"
						className="ref-market-header-btn"
						onClick={() => void handleRefreshAll()}
						disabled={busyKey === 'refresh-all'}
					>
						{t('market.plugins.refreshAll')}
					</button>
					{/* info 官方 plugins.add.actions 槽（第四轮 P1）：市场页头部插件扩展操作区（list） */}
					<PluginSlotOutlet slotId="plugins.add.actions" context={marketSlotContext} />
				</div>
			</div>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('market.plugins.scopeLabel')}</span>
				<VoidSelect
					ariaLabel={t('market.plugins.scopeLabel')}
					value={installScope}
					onChange={(value) => setInstallScope(value === 'project' ? 'project' : 'user')}
					options={[
						{ value: 'user', label: t('settings.plugins.userScope') },
						{ value: 'project', label: t('settings.plugins.projectScope'), disabled: !workspaceOpen },
					]}
				/>
			</label>
			{banner ? <div className="ref-market-error-banner">{banner.text}</div> : null}
			{caseConflicts.length > 0 ? (
				<div className="ref-market-case-conflict" role="alert">
					<strong className="ref-market-case-conflict-title">{t('settings.plugins.caseConflict.title')}</strong>
					<ul className="ref-market-case-conflict-list">
						{caseConflicts.map((conflict) => (
							<li key={`${conflict.scope}:${conflict.root}:${conflict.key}`}>
								<span>{t('settings.plugins.caseConflict.entry', { names: conflict.names.join(' / ') })}</span>
								<span className="ref-market-case-conflict-path">{conflict.root}</span>
							</li>
						))}
					</ul>
					<p className="ref-market-case-conflict-suggestion">
						{t('settings.plugins.caseConflict.suggestion')}
					</p>
				</div>
			) : null}
			<PluginInstallProgressCard
				job={installJob.job}
				starting={installJob.starting}
				cancelling={installJob.cancelling}
				onCancel={() => void installJob.cancel()}
				onRetry={() => void installJob.retry()}
				onAnswerBuildApproval={installJob.answerBuildApproval}
			/>
			<MarketFeaturedSection tab="plugins" shell={shell} />
			{loading && !state ? (
				<MarketGridSkeleton />
			) : (
				<>
					{/* info chips 常驻：筛选结果为空时仅替换网格区域，避免无法切回 */}
					<MarketChips options={chipOptions} value={filter} onChange={setFilter} />
					{filtered.length > 0 ? (
						<MarketGrid>
							{filtered.map((entry) => {
								const installed = isInstalled(entry.plugin.installs);
								const installing =
									installJob.running &&
									installJob.activeParams?.marketplaceName === entry.marketplace.name &&
									installJob.activeParams?.pluginName === entry.plugin.name;
								return (
									<MarketGridCard
										key={`${entry.marketplace.name}:${entry.plugin.name}`}
										name={entry.plugin.name}
										description={entry.plugin.description ?? t('settings.plugins.noDescription')}
										avatarText={entry.plugin.name}
										badges={[
											t('market.plugins.marketplaceBadge'),
											entry.marketplace.name,
											t(pluginSourceKindI18nKey(entry.plugin.sourceKind)),
											...(entry.plugin.version ? [`v${entry.plugin.version}`] : []),
											...entry.plugin.tags.slice(0, 2),
										]}
										action={
											<button
												type="button"
												className={`ref-market-install-btn ${installed ? 'is-installed' : ''}`}
												disabled={installed || busyKey !== null || installJob.running}
												onClick={() => void handleInstall(entry.marketplace.name, entry.plugin.name)}
											>
												{installed
													? t('market.plugins.installedInScope')
													: installing
														? t('market.card.installing')
														: t('market.card.install')}
											</button>
										}
									/>
								);
							})}
						</MarketGrid>
					) : (
						<MarketEmpty text={emptyText} />
					)}
				</>
			)}

			{/* 市场来源管理（自生态页迁入）：添加 / 定位 / 刷新 / 移除 */}
			<section className="ref-settings-agent-section ref-market-plugins-sources">
				<div className="ref-settings-agent-section-head">
					<h2 className="ref-settings-agent-section-title">{t('settings.plugins.marketplacesTitle')}</h2>
				</div>
				<p className="ref-settings-agent-section-desc">{t('settings.plugins.marketplacesDesc')}</p>
				<div className="ref-settings-agent-card ref-settings-plugins-source-card">
					<div className="ref-settings-plugins-add-row">
						<label className="ref-settings-field ref-settings-plugins-source-field">
							<span>{t('settings.plugins.sourceLabel')}</span>
							<input
								value={sourceInput}
								onChange={(event) => setSourceInput(event.target.value)}
								placeholder={t('settings.plugins.sourcePlaceholder')}
								spellCheck={false}
								onKeyDown={(event) => {
									if (event.key === 'Enter') {
										event.preventDefault();
										void handleAddMarketplace();
									}
								}}
							/>
						</label>
						<button
							type="button"
							className="ref-market-install-btn"
							onClick={() => void handleAddMarketplace()}
							disabled={busyKey === 'add-marketplace'}
							aria-busy={busyKey === 'add-marketplace'}
						>
							{busyKey === 'add-marketplace' ? t('common.loading') : t('settings.plugins.addMarketplace')}
						</button>
					</div>
					<p className="ref-settings-proxy-hint">
						{t('settings.plugins.examplesLabel')}: {sourceExamples.join('  ·  ')}
					</p>
				</div>
				<div className="ref-settings-plugins-marketplace-list">
					{state && state.marketplaces.length === 0 ? (
						<div className="ref-settings-plugins-empty">{t('settings.plugins.marketplacesEmpty')}</div>
					) : null}
					{(state?.marketplaces ?? []).map((marketplace) => (
						<div key={marketplace.name} className="ref-settings-agent-card ref-settings-plugins-marketplace-card">
							<div className="ref-settings-plugins-marketplace-top">
								<div className="ref-settings-plugins-marketplace-summary">
									<div className="ref-settings-plugins-marketplace-title-row">
										<strong className="ref-settings-agent-card-title">{marketplace.name}</strong>
										<Badge text={t(`settings.plugins.sourceKind.${marketplace.sourceKind}`)} />
										<Badge text={t('settings.plugins.pluginCount', { count: String(marketplace.pluginCount) })} />
									</div>
									<p className="ref-settings-agent-card-desc">
										{marketplace.description || marketplace.sourceLabel}
									</p>
									<div className="ref-settings-plugins-path-block">{marketplace.installLocation}</div>
									{marketplace.error ? (
										<div className="ref-settings-plugins-inline-error">{marketplace.error}</div>
									) : null}
								</div>
								<div className="ref-settings-plugins-marketplace-toolbar">
									<button
										type="button"
										className="ref-settings-plugins-marketplace-action-btn"
										onClick={() =>
											void revealPath(`reveal:marketplace:${marketplace.name}`, marketplace.installLocation)
										}
										disabled={revealBusyKey !== null}
										aria-busy={revealBusyKey === `reveal:marketplace:${marketplace.name}`}
										title={t('settings.plugins.reveal')}
										aria-label={t('settings.plugins.reveal')}
									>
										<IconFolder />
										<span>
											{revealBusyKey === `reveal:marketplace:${marketplace.name}`
												? t('common.loading')
												: t('settings.plugins.reveal')}
										</span>
									</button>
									<button
										type="button"
										className="ref-settings-plugins-marketplace-action-btn"
										onClick={() => void handleRefreshMarketplace(marketplace.name)}
										disabled={!marketplace.canRefresh || busyKey === `refresh:${marketplace.name}`}
										title={t('settings.plugins.refresh')}
									>
										<IconRefresh />
										<span>{t('settings.plugins.refresh')}</span>
									</button>
									<button
										type="button"
										className="ref-settings-plugins-marketplace-action-btn"
										onClick={() => void handleRemoveMarketplace(marketplace.name)}
										disabled={busyKey === `remove:${marketplace.name}`}
										title={t('settings.plugins.remove')}
									>
										<IconTrash />
										<span>{t('settings.plugins.remove')}</span>
									</button>
								</div>
							</div>
						</div>
					))}
				</div>
			</section>
		</div>
	);
}
