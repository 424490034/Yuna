/**
 * McpMarketView — 市场页 MCP 市场视图（透传宿主 npm 搜索市场）
 * 数据链：shell.invoke(mcp:marketSearch) → 宿主 /mcp/npm-search（npm registry MCP 包搜索）
 * 安装链：shell.invoke(mcp:marketInstall) → 宿主 /mcp/add-server（stdio npx 直装，落宿主全局库）
 * 展示层：通用网格卡（MarketGridCard + 三列响应式网格 + chips 筛选沿用 scope 快捷标签）
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { MarketChips, MarketEmpty, MarketGrid, MarketGridCard, MarketGridSkeleton } from './market/MarketGridCard';
import type { MarketChipOption } from './market/MarketGridCard';
import { MarketFeaturedSection } from './market/MarketFeaturedSection';
import { McpMarketInstallConfirm } from './market/McpMarketInstallConfirm';

/** npm MCP 包搜索结果条目（与宿主 McpNpmSearch 返回形状一致） */
interface NpmPackageItem {
	/** 包名（展示用） */
	name: string;
	/** 描述 */
	description: string;
	/** 最新版本 */
	version: string;
	/** npm 链接 */
	npmLink: string;
	/** 完整包名（安装用，如 @scope/pkg） */
	fullName: string;
	/** 命中的 scope */
	scope: string;
	/** 来源图标 URL（可选） */
	iconUrl?: string;
	/** 兼容后端 icon 字段 */
	icon?: string;
}

/** 安装失败反馈（保留重试所需的包信息） */
interface McpInstallFailure {
	/** 安装失败的包 */
	pkg: NpmPackageItem;
	/** 失败原因 */
	message: string;
}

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
	{ label: '*', value: '' },
];

/** MCP 市场视图组件 */
export function McpMarketView({ shell, installedNames, onInstalled, keyword }: Props) {
	const { t } = useI18n();
	// info 搜索结果列表
	const [results, setResults] = useState<NpmPackageItem[]>([]);
	// info 搜索中状态
	const [searching, setSearching] = useState(false);
	// info 搜索错误（安装失败单独反馈）
	const [error, setError] = useState<string | null>(null);
	// info 当前筛选值（'' 表示全部）
	const [filter, setFilter] = useState('');
	// info 安装中的包（非空时全部安装按钮禁用，防止并发重复提交）
	const [installing, setInstalling] = useState<NpmPackageItem | null>(null);
	// info 最近一次安装失败反馈（含重试所需包信息）
	const [installFailure, setInstallFailure] = useState<McpInstallFailure | null>(null);
	// info 待确认安装的包（非空即弹出确认框；确认前不发起任何请求）
	const [pendingInstall, setPendingInstall] = useState<NpmPackageItem | null>(null);
	// info 最近一次安装成功的包名（成功反馈）
	const [lastInstalledName, setLastInstalledName] = useState<string | null>(null);
	// info 本次会话内已安装包名（父级刷新前先本地去重，避免成功后重复点击）
	const [locallyInstalledNames, setLocallyInstalledNames] = useState<string[]>([]);
	// info 已安装 name 集合（小写比较，合并宿主列表与本地安装结果）
	const installedSet = useMemo(
		() => new Set([...installedNames, ...locallyInstalledNames].map((n) => n.toLowerCase())),
		[installedNames, locallyInstalledNames],
	);
	// info 搜索请求竞态守卫
	const requestIdRef = useRef(0);
	// info 安装单飞守卫：状态渲染前先同步加锁，阻断同 tick 连点
	const installingRef = useRef(false);
	// info 最新搜索执行逻辑（effect 通过 ref 调用，避免依赖 useCallback 函数）
	const searchRef = useRef<(kw: string) => Promise<void>>(async () => {});

	// info 实际搜索：走宿主 npm 搜索通道
	searchRef.current = async (kw: string) => {
		if (!shell) {
			setError(t('mcp.market.unavailable'));
			return;
		}
		const requestId = ++requestIdRef.current;
		setSearching(true);
		setError(null);
		try {
			const res = (await shell.invoke('mcp:marketSearch', { query: kw, size: 50 })) as
				| { ok?: boolean; packages?: unknown[] }
				| undefined;
			// info 竞态守卫：过期请求丢弃
			if (requestId !== requestIdRef.current) return;
			setResults(Array.isArray(res?.packages) ? (res.packages as NpmPackageItem[]) : []);
		} finally {
			if (requestId === requestIdRef.current) {
				setSearching(false);
			}
		}
	};

	// info 关键词变化防抖 300ms 触发搜索（清理函数取消过期定时器）
	useEffect(() => {
		const kw = keyword.trim();
		// info 关键词变化时清理上次安装反馈，避免旧结果串到新搜索
		setInstallFailure(null);
		setLastInstalledName(null);
		if (!kw) {
			requestIdRef.current++;
			setResults([]);
			setSearching(false);
			setError(null);
			return;
		}
		const timer = setTimeout(() => {
			void searchRef.current(kw);
		}, 300);
		return () => clearTimeout(timer);
	}, [keyword]);

	// info 安装包（走宿主 add-server 直装，成功后回调父级刷新列表）；返回是否安装成功
	const installPackage = useCallback(
		async (pkg: NpmPackageItem): Promise<boolean> => {
			if (!shell || installingRef.current) return false;
			installingRef.current = true;
			setInstalling(pkg);
			setInstallFailure(null);
			setLastInstalledName(null);
			try {
				const result = (await shell.invoke('mcp:marketInstall', {
					name: pkg.name,
					fullName: pkg.fullName,
				})) as { ok?: boolean; error?: string };
				if (!result?.ok) {
					setInstallFailure({ pkg, message: result?.error || t('mcp.market.installFailed') });
					return false;
				}
				// info 本地先登记已装，父级刷新生效前先阻断重复安装
				setLocallyInstalledNames((prev) =>
					prev.includes(pkg.name.toLowerCase()) ? prev : [...prev, pkg.name.toLowerCase()],
				);
				setLastInstalledName(pkg.name);
				onInstalled();
				return true;
			} catch (err) {
				setInstallFailure({
					pkg,
					message: err instanceof Error ? err.message : t('mcp.market.installFailed'),
				});
				return false;
			} finally {
				installingRef.current = false;
				setInstalling(null);
			}
		},
		[shell, t, onInstalled],
	);

	// info 点击安装：先打开确认框（shell 不可用时降级提示，不进入确认也不发请求）
	const requestInstall = useCallback(
		(pkg: NpmPackageItem) => {
			if (!shell) {
				setError(t('mcp.market.unavailable'));
				return;
			}
			if (installingRef.current) return;
			setPendingInstall(pkg);
		},
		[shell, t],
	);

	// info 确认安装：显式确认后才调用安装；安装中重复确认直接忽略（单飞守卫在 installPackage 内）
	const confirmInstall = useCallback(async () => {
		const pkg = pendingInstall;
		if (!pkg || installingRef.current) return;
		await installPackage(pkg);
		// info 成功/失败均关闭确认框；失败原因保留在页内错误横幅并可重试
		setPendingInstall(null);
	}, [pendingInstall, installPackage]);

	// info 取消安装：不发起任何请求，安装进行中不允许取消
	const cancelInstall = useCallback(() => {
		if (installingRef.current) return;
		setPendingInstall(null);
	}, []);

	// info 安装失败重试：重新走显式确认，确认后才再次请求
	const retryInstall = useCallback(() => {
		if (installFailure) {
			requestInstall(installFailure.pkg);
		}
	}, [installFailure, requestInstall]);

	// info chips 选项：全部 / 已安装 + npm scope 快捷标签
	const chipOptions = useMemo<MarketChipOption[]>(
		() => [
			{ value: 'all', label: t('market.chip.all') },
			{ value: 'installed', label: t('market.chip.installed') },
			...SCOPE_OPTIONS
				.filter((opt) => opt.value !== '')
				.map((opt) => ({ value: opt.value, label: opt.label })),
		],
		[t],
	);

	// info 筛选后的结果（chip 单选即时过滤）
	const filtered = useMemo(() => {
		if (!filter) {
			return results;
		}
		if (filter === 'all') {
			return results;
		}
		if (filter === 'installed') {
			return results.filter((pkg) => installedSet.has(pkg.name.toLowerCase()));
		}
		return results.filter((pkg) => pkg.scope === filter || pkg.fullName.startsWith(filter));
	}, [results, filter, installedSet]);

	// info 空态文案：已安装筛选 / 搜索无结果 / 初始提示 三态区分
	const emptyText = useMemo(() => {
		if (filter === 'installed') {
			return t('mcp.market.empty.installed');
		}
		const kw = keyword.trim();
		return kw ? t('mcp.market.empty.noResults', { keyword: kw }) : t('mcp.market.empty.initial');
	}, [filter, keyword, t]);

	// info 页内不再渲染搜索框（市场页页头搜索框为唯一入口，经 keyword 受控同步）
	return (
		<div className="ref-settings-agent-import-box">
			<p className="ref-settings-agent-section-desc">{t('mcp.market.hint')}</p>
			{error ? <p className="ref-settings-agent-import-error">{error}</p> : null}
			{installing ? (
				<div className="ref-mcp-market-progress" role="status" aria-live="polite">
					<span className="ref-mcp-market-progress-dot" aria-hidden />
					<span>{t('mcp.market.installProgress', { name: installing.name })}</span>
				</div>
			) : null}
			{lastInstalledName ? (
				<div className="ref-mcp-market-success" role="status">
					<span>{t('mcp.market.installSuccess', { name: lastInstalledName })}</span>
					<span className="ref-mcp-market-success-scope">
						{t('mcp.market.installSuccessScope', {
							scope: t('mcp.market.installConfirm.scopeUser'),
						})}
					</span>
				</div>
			) : null}
			{installFailure ? (
				<div className="ref-market-error-banner" role="alert">
					<span>
						{t('mcp.market.installFailedDetail', {
							name: installFailure.pkg.name,
							error: installFailure.message,
						})}
					</span>
					<button
						type="button"
						className="ref-market-error-retry"
						onClick={retryInstall}
						disabled={installing !== null}
					>
						{t('mcp.market.installRetry')}
					</button>
				</div>
			) : null}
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
						<MarketEmpty text={emptyText} />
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
