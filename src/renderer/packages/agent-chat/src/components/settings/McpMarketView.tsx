/**
 * McpMarketView — 市场页 MCP 市场视图（透传宿主 npm 搜索市场）
 * 数据链：shell.invoke(mcp:marketSearch) → 宿主 /mcp/npm-search（npm registry MCP 包搜索）
 * 安装链：shell.invoke(mcp:marketInstall) → 宿主 /mcp/add-server（stdio npx 直装，落宿主全局库）
 * 展示层：通用网格卡 + 按真实原因分层的空态 + 安装阶段/回滚反馈
 */
import { useCallback, useMemo } from 'react';
import { useI18n } from '../../i18n';
import { MarketChips, MarketEmpty, MarketGrid, MarketGridCard, MarketGridSkeleton } from './market/MarketGridCard';
import type { MarketChipOption } from './market/MarketGridCard';
import { MarketFeaturedSection } from './market/MarketFeaturedSection';
import { McpMarketInstallConfirm } from './market/McpMarketInstallConfirm';
import { McpMarketInstallProgress } from './market/McpMarketInstallProgress';
import { createMarketSourceBadge } from './market/marketSourceBadgeCore';
import type { McpMarketPackage } from './market/mcpMarketTypes';
import { useMcpMarket } from './market/useMcpMarket';

type Props = {
	/** 平台 shell（市场通道仅在平台环境可用） */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 已安装 server 的 name 集合（命中则禁用重复安装） */
	installedNames: string[];
	/** 安装成功回调（父级刷新 MCP 列表） */
	onInstalled: () => void;
	/** 受控搜索关键词（市场页页头搜索框唯一入口） */
	keyword: string;
};

/** scope 快捷标签（与宿主市场面板一致） */
const SCOPE_OPTIONS: ReadonlyArray<{ label: string; value: string }> = [
	{ label: '@modelcontextprotocol', value: '@modelcontextprotocol' },
	{ label: '@mcpmarket', value: '@mcpmarket' },
	{ label: '@gongrzhe', value: '@gongrzhe' },
];

/** MCP 市场视图组件 */
export function McpMarketView({ shell, installedNames, onInstalled, keyword }: Props) {
	const { t } = useI18n();
	// info 市场搜索/安装状态与动作
	const {
		searching,
		error,
		filter,
		setFilter,
		installing,
		pendingInstall,
		installPhase,
		installedSet,
		filtered,
		emptyReason,
		requestInstall,
		confirmInstall,
		cancelInstall,
		retryInstall,
		retrySearch,
	} = useMcpMarket({ shell, installedNames, onInstalled, keyword });

	// info chips 选项：全部 / 已安装 + npm scope 快捷标签
	const chipOptions = useMemo<MarketChipOption[]>(
		() => [
			{ value: 'all', label: t('market.chip.all') },
			{ value: 'installed', label: t('market.chip.installed') },
			...SCOPE_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label })),
		],
		[t],
	);

	// info 来源徽标：按条目真实来源字段解析，缺省/未知返回 null 由卡片隐藏
	const resolveSourceBadge = useCallback(
		(pkg: McpMarketPackage) => createMarketSourceBadge(pkg, t),
		[t],
	);

	// info 空态文案：每个真实原因独立文案，避免通用空文案
	const emptyText = useMemo(() => {
		switch (emptyReason) {
			case 'channel':
				return t('mcp.market.empty.unavailable');
			case 'network':
				return t('mcp.market.empty.network');
			case 'noResults':
				return t('mcp.market.empty.noResults', { keyword: keyword.trim() });
			case 'installed':
				return t('mcp.market.empty.installed');
			case 'filtered':
				return t('mcp.market.empty.filtered');
			case 'initial':
				return t('mcp.market.empty.initial');
			default:
				return '';
		}
	}, [emptyReason, keyword, t]);

	// info 页内不再渲染搜索框（市场页页头搜索框为唯一入口，经 keyword 受控同步）
	return (
		<div className="ref-settings-agent-import-box">
			<p className="ref-settings-agent-section-desc">{t('mcp.market.hint')}</p>
			{error ? <p className="ref-settings-agent-import-error">{error}</p> : null}
			<McpMarketInstallProgress phase={installPhase} onRetry={retryInstall} />
			<MarketFeaturedSection tab="mcp" shell={shell} />
			{searching ? (
				<MarketGridSkeleton />
			) : (
				<>
					{/* info chips 常驻：筛选结果为空时仅替换网格区域，避免无法切回 */}
					<MarketChips options={chipOptions} value={filter || 'all'} onChange={(v) => setFilter(v === 'all' ? '' : v)} />
					{filtered.length > 0 ? (
						<MarketGrid>
							{filtered.map((pkg) => {
								const installed = installedSet.has(pkg.name.toLowerCase());
								const installingThis = installing?.fullName === pkg.fullName;
								return (
									<MarketGridCard
										key={pkg.fullName}
										name={pkg.name}
										description={pkg.description}
										avatarText={pkg.name}
										iconUrl={pkg.iconUrl || pkg.icon}
										sourceBadge={resolveSourceBadge(pkg)}
										badges={pkg.version ? [pkg.fullName, `v${pkg.version}`] : [pkg.fullName]}
										action={
											<button
												type="button"
												className={`ref-market-install-btn ${installed ? 'is-installed' : ''}`}
												disabled={installed || installing !== null}
												aria-busy={installingThis}
												onClick={() => requestInstall(pkg)}
											>
												{installed
													? t('mcp.market.installed')
													: installingThis
														? t('mcp.market.installing')
														: t('mcp.market.install')}
											</button>
										}
									/>
								);
							})}
						</MarketGrid>
					) : (
						<MarketEmpty
							text={emptyText}
							action={
								emptyReason === 'network' ? (
									<button
										type="button"
										className="ref-market-error-retry"
										onClick={retrySearch}
										disabled={searching}
									>
										{t('mcp.market.empty.retry')}
									</button>
								) : null
							}
						/>
					)}
				</>
			)}
			{/* info 安装确认框：展示包名/完整包/命令/scope，显式确认后才发起安装 */}
			<McpMarketInstallConfirm
				target={pendingInstall}
				installing={installing !== null}
				onConfirm={() => void confirmInstall()}
				onCancel={cancelInstall}
			/>
		</div>
	);
}

