/**
 * McpMarketView — 设置页 MCP 市场内联面板（透传宿主 npm 搜索市场）
 * 数据链：shell.invoke(mcp:marketSearch) → 宿主 /mcp/npm-search（npm registry MCP 包搜索）
 * 安装链：shell.invoke(mcp:marketInstall) → 宿主 /mcp/add-server（stdio npx 直装，落宿主全局库）
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';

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
}

type Props = {
	/** 平台 shell（市场通道仅在平台环境可用） */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 已安装 server 的 name 集合（命中则禁用重复安装） */
	installedNames: string[];
	/** 安装成功回调（父级刷新 MCP 列表） */
	onInstalled: () => void;
};

/** scope 快捷标签（与宿主市场面板一致） */
const SCOPE_OPTIONS: ReadonlyArray<{ label: string; value: string }> = [
	{ label: '@modelcontextprotocol', value: '@modelcontextprotocol' },
	{ label: '@mcpmarket', value: '@mcpmarket' },
	{ label: '@gongrzhe', value: '@gongrzhe' },
	{ label: '*', value: '' },
];

/** MCP 市场面板组件 */
export function McpMarketView({ shell, installedNames, onInstalled }: Props) {
	const { t } = useI18n();
	// info 搜索关键词（默认 @modelcontextprotocol，与宿主市场一致）
	const [keyword, setKeyword] = useState('@modelcontextprotocol');
	// info 搜索结果列表
	const [results, setResults] = useState<NpmPackageItem[]>([]);
	// info 搜索中状态
	const [searching, setSearching] = useState(false);
	// info 搜索/安装错误
	const [error, setError] = useState<string | null>(null);
	// info 安装中的包 fullName（per-item loading）
	const [installingId, setInstallingId] = useState<string | null>(null);
	// info 已安装 name 集合（小写比较）
	const installedSet = useMemo(() => new Set(installedNames.map((n) => n.toLowerCase())), [installedNames]);
	// info 搜索请求竞态守卫
	const requestIdRef = useRef(0);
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

	// info 安装包（走宿主 add-server 直装，成功后回调父级刷新列表）
	const installPackage = async (pkg: NpmPackageItem) => {
		if (!shell || installingId) return;
		setInstallingId(pkg.fullName);
		setError(null);
		try {
			const result = (await shell.invoke('mcp:marketInstall', {
				name: pkg.name,
				fullName: pkg.fullName,
			})) as { ok?: boolean; error?: string };
			if (!result?.ok) {
				setError(result?.error || t('mcp.market.installFailed'));
				return;
			}
			onInstalled();
		} finally {
			setInstallingId(null);
		}
	};

	return (
		<div className="ref-settings-agent-import-box">
			<label className="ref-settings-field">
				<span>{t('mcp.market.searchPh')}</span>
				<input
					type="text"
					value={keyword}
					onChange={(e) => setKeyword(e.target.value)}
					placeholder={t('mcp.market.searchPh')}
				/>
			</label>
			<div className="ref-settings-plugins-badge-row">
				{SCOPE_OPTIONS.map((opt) => (
					<button
						key={opt.label}
						type="button"
						className="ref-settings-agent-market-source"
						onClick={() => setKeyword(opt.value)}
					>
						{opt.label}
					</button>
				))}
			</div>
			<p className="ref-settings-agent-section-desc">{t('mcp.market.hint')}</p>
			{error ? <p className="ref-settings-agent-import-error">{error}</p> : null}
			{searching ? (
				<p className="ref-settings-agent-empty">{t('mcp.market.searching')}</p>
			) : results.length > 0 ? (
				<ul className="ref-settings-agent-skill-disk-list">
					{results.map((pkg) => {
						const installed = installedSet.has(pkg.name.toLowerCase());
						const installing = installingId === pkg.fullName;
						return (
							<li key={pkg.fullName} className="ref-settings-agent-skill-disk-card">
								<div className="ref-settings-agent-skill-disk-main">
									<div className="ref-settings-plugins-badge-row">
										<span className="ref-settings-agent-market-source">{pkg.fullName}</span>
										{pkg.version ? (
											<span className="ref-settings-agent-market-source">v{pkg.version}</span>
										) : null}
									</div>
									<div className="ref-settings-agent-skill-disk-title">{pkg.name}</div>
									<div className="ref-settings-agent-skill-disk-desc">{pkg.description}</div>
								</div>
								<div className="ref-settings-agent-skill-disk-actions">
									<button
										type="button"
										className="ref-settings-agent-new-btn ref-settings-agent-new-btn--secondary"
										disabled={installed || installing}
										onClick={() => void installPackage(pkg)}
									>
										{installed
											? t('mcp.market.installed')
											: installing
												? t('mcp.market.installing')
												: t('mcp.market.install')}
									</button>
								</div>
							</li>
						);
					})}
				</ul>
			) : (
				<p className="ref-settings-agent-empty">{t('mcp.market.noResults')}</p>
			)}
		</div>
	);
}
