/**
 * useExtensionsPanel — 扩展面板的组装 hook（Phase 5）。
 *
 * 组合已安装列表（useInstalledExtensions）与市场搜索（useMarketSearch）两个数据流，
 * 并在其上收敛详情视图与全部写动作（安装 / 卸载 / 启停 / VSIX），
 * 使面板根组件只做展示组装。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
	getExtensionDetail,
	getHostSettings,
	installExtension,
	installExtensionFromVsix,
	pickVsixFile,
	restartExtension,
	setExtensionEnabled,
	parseVscodeSyncImportProgress,
	syncExtensionsFromVscode,
	uninstallExtension,
} from '../extensionsClient';
import type { ExtDetail, ExtRegistryItem, ExtVscodeSyncProgress, ExtVscodeSyncResult } from '../extensionsClient';
import { notifyExtHostRegistrySync, subscribeExtRegisterProgress } from '../extHostNotify';
import { useInstalledExtensions } from './useInstalledExtensions';
import { useMarketSearch } from './useMarketSearch';
import type { InstalledExtensionsState } from './useInstalledExtensions';
import type { MarketSearchState } from './useMarketSearch';

/** shell 通道类型（推送订阅用） */
type Shell = NonNullable<Window['yunaShell']>;

/** 分区：已安装 / 市场 */
export type ExtensionsSection = 'installed' | 'market';

/** 把错误转成可展示文案 */
export function errorTextOf(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

/** 扩展面板控制器（状态 + 动作） */
export interface ExtensionsPanelController {
	/** 当前分区 */
	section: ExtensionsSection;
	/** 切换分区 */
	setSection: (section: ExtensionsSection) => void;
	/** 搜索/过滤关键词 */
	query: string;
	/** 更新关键词 */
	setQuery: (query: string) => void;
	/** 已安装列表数据流 */
	installed: InstalledExtensionsState;
	/** 市场搜索数据流 */
	market: MarketSearchState;
	/** 生效市场源 */
	marketplaceUrl: string;
	/** 详情数据 */
	detail: ExtDetail | null;
	/** 详情视图是否打开 */
	detailOpen: boolean;
	/** 详情加载中 */
	detailLoading: boolean;
	/** 行级忙碌标识（扩展 id / 'vsix'） */
	busyId: string | null;
	/** 动作错误 */
	actionError: string | null;
	/** 待确认卸载的扩展 id */
	pendingRemove: string | null;
	/** 刷新已安装列表与宿主设置 */
	refreshAll: () => void;
	/** 打开详情 */
	openDetail: (id: string) => void;
	/** 关闭详情 */
	closeDetail: () => void;
	/** 从市场安装 */
	installFromMarket: (id: string, version: string) => void;
	/** 从本地 .vsix 安装（原生文件选择） */
	installFromVsix: () => void;
	/** 按绝对路径安装 .vsix（拖放落点用，调用方已从 File 解析出路径） */
	installVsixPath: (path: string) => void;
	/** 切换启停 */
	toggleEnabled: (item: ExtRegistryItem) => void;
	/** 请求卸载（进入二次确认） */
	requestRemove: (id: string) => void;
	/** 取消卸载确认 */
	cancelRemove: () => void;
	/** 确认卸载 */
	confirmRemove: (id: string) => void;
	/** 详情内卸载 */
	uninstallFromDetail: () => void;
	/** 上报面板级错误（拖放落点非法等，由展示层构造文案） */
	reportError: (message: string) => void;
	/** VS Code 同步状态（进度与结论由展示层渲染文案） */
	vscodeSync: { busy: boolean; result: ExtVscodeSyncResult | null; progress: ExtVscodeSyncProgress | null };
	/** 从本机 VS Code 默认目录同步扩展 */
	syncFromVscode: () => void;
}

/** 扩展面板数据流 hook */
export function useExtensionsPanel(shell: Shell | undefined): ExtensionsPanelController {
	const [section, setSection] = useState<ExtensionsSection>('installed');
	const [query, setQuery] = useState('');
	const [marketplaceUrl, setMarketplaceUrl] = useState('');
	const [detail, setDetail] = useState<ExtDetail | null>(null);
	const [detailOpen, setDetailOpen] = useState(false);
	const [detailLoading, setDetailLoading] = useState(false);
	const [busyId, setBusyId] = useState<string | null>(null);
	const [actionError, setActionError] = useState<string | null>(null);
	const [pendingRemove, setPendingRemove] = useState<string | null>(null);
	// info 详情竞态守卫：仅最后一次 openDetail 的响应允许写入状态，拦截旧响应晚到覆盖
	const latestDetailIdRef = useRef<string | null>(null);
	// info VS Code 同步：忙碌位、最近一次结论与两阶段进度
	const [syncBusy, setSyncBusy] = useState(false);
	const [syncResult, setSyncResult] = useState<ExtVscodeSyncResult | null>(null);
	const [syncProgress, setSyncProgress] = useState<ExtVscodeSyncProgress | null>(null);

	const installed = useInstalledExtensions(shell, query);
	const market = useMarketSearch(section === 'market', query);
	const { refresh: refreshInstalled, clearProgress } = installed;

	/** 拉取宿主设置（仅用于展示生效市场源，失败静默） */
	const refreshSettings = useCallback(async () => {
		try {
			setMarketplaceUrl((await getHostSettings()).marketplaceUrl);
		} catch {
			// info 设置读取失败不影响面板主体（已安装列表仍可用）
		}
	}, []);

	useEffect(() => {
		void refreshSettings();
	}, [refreshSettings]);

	// info 同步进度：复制阶段来自主进程广播，加载阶段来自宿主注册循环（同窗口逐条发布）
	useEffect(() => {
		const offImport = shell?.subscribeExtensionsInstallProgress?.((payload) => {
			const progress = parseVscodeSyncImportProgress(payload);
			if (progress) {
				setSyncProgress(progress);
			}
		});
		const offRegister = subscribeExtRegisterProgress((progress) => {
			setSyncProgress({ phase: 'register', done: progress.done, total: progress.total, id: progress.id });
		});
		return () => {
			offImport?.();
			offRegister();
		};
	}, [shell]);

	/** 统一执行带 busy 与错误反馈的动作，结束后刷新已安装列表 */
	const runAction = useCallback(
		async (key: string, action: () => Promise<void>) => {
			setBusyId(key);
			setActionError(null);
			try {
				await action();
			} catch (error) {
				setActionError(errorTextOf(error));
			} finally {
				await refreshInstalled();
				notifyExtHostRegistrySync();
				setBusyId(null);
			}
		},
		[refreshInstalled]
	);

	/** 从市场安装指定版本（成功后清理该扩展的进度条） */
	const installFromMarket = useCallback(
		(id: string, version: string) => {
			void runAction(id, async () => {
				await installExtension(id, version);
				clearProgress(id);
			});
		},
		[runAction, clearProgress]
	);

	/** 执行 VS Code 同步：成功后刷新已安装列表并通知宿主比对 */
	const runVscodeSync = useCallback(async () => {
		setSyncBusy(true);
		setActionError(null);
		try {
			setSyncResult(await syncExtensionsFromVscode());
		} catch (error) {
			setActionError(errorTextOf(error));
		} finally {
			await refreshInstalled();
			notifyExtHostRegistrySync();
			setSyncBusy(false);
		}
	}, [refreshInstalled]);

	/** 从本机 VS Code 默认目录同步（面板工具栏入口） */
	const syncFromVscode = useCallback(() => {
		void runVscodeSync();
	}, [runVscodeSync]);

	/** 从本地 .vsix 安装（原生文件选择取消时不动作） */
	const installFromVsix = useCallback(() => {
		void runAction('vsix', async () => {
			const path = await pickVsixFile();
			if (!path) {
				return;
			}
			await installExtensionFromVsix(path);
		});
	}, [runAction]);

	/** 按绝对路径安装 .vsix（拖放落点） */
	const installVsixPath = useCallback(
		(path: string) => {
			void runAction('vsix', async () => {
				await installExtensionFromVsix(path);
			});
		},
		[runAction]
	);

	/** 打开扩展详情（结果经 latestDetailIdRef 竞态守卫后写入状态） */
	const openDetail = useCallback((id: string) => {
		latestDetailIdRef.current = id;
		setDetailOpen(true);
		setDetail(null);
		setDetailLoading(true);
		void getExtensionDetail(id)
			.then((result) => {
				if (latestDetailIdRef.current === id) {
					setDetail(result);
				}
			})
			.catch((error: unknown) => {
				if (latestDetailIdRef.current === id) {
					setActionError(errorTextOf(error));
				}
			})
			.finally(() => {
				if (latestDetailIdRef.current === id) {
					setDetailLoading(false);
				}
			});
	}, []);

	return {
		section,
		setSection,
		query,
		setQuery,
		installed,
		market,
		marketplaceUrl,
		detail,
		detailOpen,
		detailLoading,
		busyId,
		actionError,
		pendingRemove,
		refreshAll: () => {
			void refreshInstalled();
			void refreshSettings();
		},
		openDetail,
		closeDetail: () => setDetailOpen(false),
		installFromMarket,
		installFromVsix,
		installVsixPath,
		toggleEnabled: (item) =>
			void runAction(item.id, async () => {
				// info 崩溃停用的扩展「启用」语义为手动重启：清熔断计数与注册表崩溃态（design 第七节第 4 条）
				if (item.status === 'crashed') {
					await restartExtension(item.id);
					return;
				}
				await setExtensionEnabled(item.id, !item.enabled);
			}),
		requestRemove: setPendingRemove,
		cancelRemove: () => setPendingRemove(null),
		confirmRemove: (id) => {
			setPendingRemove(null);
			void runAction(id, async () => {
				await uninstallExtension(id);
			});
		},
		reportError: (message: string) => setActionError(message),
		vscodeSync: { busy: syncBusy, result: syncResult, progress: syncProgress },
		syncFromVscode,
		uninstallFromDetail: () => {
			const id = detail?.id;
			if (!id) {
				return;
			}
			void runAction(id, async () => {
				await uninstallExtension(id);
				setDetailOpen(false);
			});
		},
	};
}
