/**
 * useInstalledExtensions — 已安装扩展列表数据流（Phase 5）。
 *
 * 负责：注册表读取、关键词本地过滤、安装进度推送订阅、列表变更推送刷新。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getCompatStatuses, listInstalledExtensions } from '../extensionsClient';
import type { ExtCompatStatus, ExtInstallProgress, ExtRegistryItem } from '../extensionsClient';

/** shell 通道类型（推送订阅用） */
type Shell = NonNullable<Window['yunaShell']>;

/** 把错误转成可展示文案 */
function errorTextOf(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

/** 已安装列表状态 */
export interface InstalledExtensionsState {
	/** 已按关键词过滤的列表 */
	items: ExtRegistryItem[];
	/** 未过滤总数（分区标签计数用） */
	count: number;
	/** 加载中 */
	loading: boolean;
	/** 失败原因 */
	error: string | null;
	/** 扩展 id → 已安装版本 */
	versionOf: Map<string, string>;
	/** 扩展 id → 下载进度 */
	progress: Record<string, ExtInstallProgress>;
	/** 重新拉取列表 */
	refresh: () => Promise<void>;
	/** 清理某扩展的进度条（安装结束后调用） */
	clearProgress: (id: string) => void;
}

/** 已安装扩展列表数据流 */
export function useInstalledExtensions(shell: Shell | undefined, keyword: string): InstalledExtensionsState {
	const [installed, setInstalled] = useState<ExtRegistryItem[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [progress, setProgress] = useState<Record<string, ExtInstallProgress>>({});

	/** 拉取已安装列表（失败保留上次结果并提示） */
	const refresh = useCallback(async () => {
		setLoading(true);
		try {
			// info 兼容状态与列表并行拉取：任一侧失败不阻断另一侧（兼容缺失回落 null）
			const [list, statuses] = await Promise.all([
				listInstalledExtensions(),
				getCompatStatuses().catch((): ExtCompatStatus[] => []),
			]);
			const compatById = new Map(statuses.map((status) => [status.id, status]));
			setInstalled(list.map((item) => ({ ...item, compat: compatById.get(item.id) ?? null })));
			setError(null);
		} catch (err) {
			setError(errorTextOf(err));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	// info 主进程推送：安装/卸载/启停后刷新列表；下载进度实时落到行内进度条
	useEffect(() => {
		if (!shell?.subscribeExtensionsChanged || !shell.subscribeExtensionsInstallProgress) {
			return undefined;
		}
		const offChanged = shell.subscribeExtensionsChanged(() => {
			void refresh();
		});
		const offProgress = shell.subscribeExtensionsInstallProgress((payload) => {
			// info 该通道同时承载 VS Code 同步的复制进度（kind=vscode-sync，无字节数/百分比），
			// info 直接当下载进度用会让行内进度条出现无意义数据，故按 kind 过滤
			if (typeof payload === 'object' && payload !== null && (payload as { kind?: unknown }).kind === 'vscode-sync') {
				return;
			}
			const item = payload as ExtInstallProgress;
			if (!item?.id) {
				return;
			}
			setProgress((prev) => ({ ...prev, [item.id as string]: item }));
		});
		return () => {
			offChanged();
			offProgress();
		};
	}, [shell, refresh]);

	/** 扩展 id → 已安装版本 */
	const versionOf = useMemo(() => {
		const map = new Map<string, string>();
		for (const item of installed) {
			map.set(item.id, item.version);
		}
		return map;
	}, [installed]);

	/** 按关键词本地过滤（与市场搜索共用同一输入框） */
	const items = useMemo(() => {
		const normalized = keyword.trim().toLowerCase();
		if (!normalized) {
			return installed;
		}
		return installed.filter(
			(item) => item.id.toLowerCase().includes(normalized) || item.version.toLowerCase().includes(normalized)
		);
	}, [installed, keyword]);

	/** 清理某扩展的进度条（安装结束后调用） */
	const clearProgress = useCallback((id: string) => {
		setProgress((prev) => {
			const next = { ...prev };
			delete next[id];
			return next;
		});
	}, []);

	// info 返回对象 memo 化：消费方 useCallback/useEffect 的依赖需保持稳定引用
	return useMemo(
		() => ({
			items,
			count: installed.length,
			loading,
			error,
			versionOf,
			progress,
			refresh,
			clearProgress,
		}),
		[items, installed.length, loading, error, versionOf, progress, refresh, clearProgress]
	);
}
