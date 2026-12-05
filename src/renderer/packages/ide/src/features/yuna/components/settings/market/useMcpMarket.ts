/**
 * useMcpMarket — MCP 市场搜索/安装状态与副作用。
 * 搜索按关键词防抖并区分网络失败；安装保留显式确认、单飞防重复与失败重试；
 * 空态原因与安装阶段均由真实状态推导，便于视图分层展示。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../i18n';
import {
	filterMarketPackages,
	resolveInstallPhase,
	resolveMarketEmptyReason,
	sanitizeInstallErrorMessage,
} from './mcpMarketInstallStages';
import type { MarketEmptyReason } from './mcpMarketInstallStages';
import type {
	McpMarketInstallFailure,
	McpMarketPackage,
	UseMcpMarketOptions,
	UseMcpMarketResult,
} from './mcpMarketTypes';

/** MCP 市场状态 Hook */
export function useMcpMarket({ shell, installedNames, onInstalled, keyword }: UseMcpMarketOptions): UseMcpMarketResult {
	const { t } = useI18n();
	// info 搜索结果列表
	const [results, setResults] = useState<McpMarketPackage[]>([]);
	// info 搜索中状态
	const [searching, setSearching] = useState(false);
	// info 搜索失败标记（网络/通道异常，与安装失败分开反馈）
	const [searchFailed, setSearchFailed] = useState(false);
	// info 页内操作错误（如无 shell 时点击安装）
	const [error, setError] = useState<string | null>(null);
	// info 当前筛选值（'' 表示全部）
	const [filter, setFilter] = useState('');
	// info 安装中的包（非空时全部安装按钮禁用，防止并发重复提交）
	const [installing, setInstalling] = useState<McpMarketPackage | null>(null);
	// info 最近一次安装失败反馈（含重试所需包信息）
	const [installFailure, setInstallFailure] = useState<McpMarketInstallFailure | null>(null);
	// info 待确认安装的包（非空即弹出确认框；确认前不发起任何请求）
	const [pendingInstall, setPendingInstall] = useState<McpMarketPackage | null>(null);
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

	// info 实际搜索：走宿主 npm 搜索通道，异常与空结果分别落位
	searchRef.current = async (kw: string) => {
		if (!shell) {
			setResults([]);
			setSearchFailed(false);
			return;
		}
		const requestId = ++requestIdRef.current;
		setSearching(true);
		setError(null);
		setSearchFailed(false);
		try {
			const res = (await shell.invoke('mcp:marketSearch', { query: kw, size: 50 })) as
				| { ok?: boolean; packages?: unknown[] }
				| null
				| undefined;
			// info 竞态守卫：过期请求丢弃
			if (requestId !== requestIdRef.current) return;
			if (!res || res.ok === false) {
				setResults([]);
				setSearchFailed(true);
				return;
			}
			setResults(Array.isArray(res.packages) ? (res.packages as McpMarketPackage[]) : []);
		} catch {
			if (requestId === requestIdRef.current) {
				setResults([]);
				setSearchFailed(true);
			}
		} finally {
			if (requestId === requestIdRef.current) {
				setSearching(false);
			}
		}
	};

	// info 关键词变化防抖 300ms 触发搜索（清理函数取消过期定时器）
	useEffect(() => {
		const kw = keyword.trim();
		// info 关键词变化时清理上次安装/搜索反馈，避免旧结果串到新搜索
		setInstallFailure(null);
		setLastInstalledName(null);
		setSearchFailed(false);
		// info 失效在途旧请求，避免新关键词下短暂串入旧结果
		requestIdRef.current++;
		if (!kw) {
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
		async (pkg: McpMarketPackage): Promise<boolean> => {
			if (!shell || installingRef.current) return false;
			installingRef.current = true;
			setInstalling(pkg);
			setInstallFailure(null);
			setLastInstalledName(null);
			try {
				const result = (await shell.invoke('mcp:marketInstall', {
					name: pkg.name,
					fullName: pkg.fullName,
				})) as { ok?: boolean; error?: string } | null | undefined;
				if (!result?.ok) {
					setInstallFailure({
						pkg,
						message: sanitizeInstallErrorMessage(result?.error, t('mcp.market.installFailed')),
					});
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
					message: sanitizeInstallErrorMessage(
						err instanceof Error ? err.message : undefined,
						t('mcp.market.installFailed'),
					),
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
		(pkg: McpMarketPackage) => {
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

	// info 搜索失败重试：忽略防抖立即重新搜索（进行中直接忽略）
	const retrySearch = useCallback(() => {
		const kw = keyword.trim();
		if (!kw || searching) return;
		void searchRef.current(kw);
	}, [keyword, searching]);

	// info 筛选后的结果（chip 单选即时过滤）
	const filtered = useMemo(
		() => filterMarketPackages({ results, filter, installedSet }),
		[results, filter, installedSet],
	);

	// info 空态按真实原因分层：通道/网络/初始/无结果/筛选/已安装
	const emptyReason = useMemo<MarketEmptyReason | null>(
		() =>
			resolveMarketEmptyReason({
				hasShell: shell !== null,
				keyword,
				searching,
				hasSearchError: searchFailed,
				filter,
				totalCount: results.length,
				filteredCount: filtered.length,
			}),
		[shell, keyword, searching, searchFailed, filter, results.length, filtered.length],
	);

	// info 安装阶段：失败 > 安装中 > 成功 > 待确认 > 空闲
	const installPhase = useMemo(
		() =>
			resolveInstallPhase({
				failureName: installFailure?.pkg.name ?? null,
				failureMessage: installFailure?.message ?? null,
				installingName: installing?.name ?? null,
				installedName: lastInstalledName,
				pendingName: pendingInstall?.name ?? null,
			}),
		[installFailure, installing, lastInstalledName, pendingInstall],
	);

	return {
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
	};
}
