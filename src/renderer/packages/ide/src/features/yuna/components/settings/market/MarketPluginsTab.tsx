/**
 * MarketPluginsTab — 市场页插件 tab。
 * 从 SettingsPluginsPanel 抽取的 marketplace 浏览/安装域：市场列表 + 刷新 + 安装 + 本地目录导入 + 拖拽。
 * 管理域（卸载/启停/路径 reveal）留在生态页 SettingsPluginsPanel。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PluginInstallScope, PluginPanelState } from '../../../types/pluginMarketplaceTypes';
import { useI18n } from '../../../i18n';
import { pluginSourceKindI18nKey } from '../../../utils/pluginSourceKind';
import { VoidSelect } from '../../common/VoidSelect';
import { MarketChips, MarketEmpty, MarketGrid, MarketGridCard, MarketGridSkeleton } from './MarketGridCard';
import type { MarketChipOption } from './MarketGridCard';
import { MarketFeaturedSection } from './MarketFeaturedSection';
import type { MarketPanelTabBaseProps } from './marketTabTypes';
import { PluginInstallProgressCard } from '../plugins/PluginInstallProgressCard';
import { usePluginInstallJob } from '../plugins/usePluginInstallJob';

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

/** 插件市场 tab 组件 */
export function MarketPluginsTab({ shell, workspaceOpen, dropDir, onClearDropDir, localInstallSignal }: MarketPluginsTabProps) {
	const { t } = useI18n();
	// info 面板状态（marketplace 清单）
	const [state, setState] = useState<PluginPanelState | null>(null);
	// info 首次加载中
	const [loading, setLoading] = useState(true);
	// info 请求进行中的动作键（per-item loading / 守卫）
	const [busyKey, setBusyKey] = useState<string | null>(null);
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

	// info 稳定发起引用（供 effect 使用，避免依赖每次渲染变化的回调）
	const startInstallRef = useRef(installJob.start);
	startInstallRef.current = installJob.start;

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
		void startInstallRef.current({ pluginName: dropDir, scope: 'user' });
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
				await startInstallRef.current({ pluginName: picked.path, scope: 'user' });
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

	/** 安装插件（任务式：进度/取消/失败原因由进度卡片承担） */
	const handleInstall = useCallback(
		async (marketplaceName: string, pluginName: string) => {
			if (!shell || installJob.running) {
				return;
			}
			await installJob.start({ marketplaceName, pluginName, scope: installScope });
		},
		[installJob, installScope, shell],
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
		</div>
	);
}
