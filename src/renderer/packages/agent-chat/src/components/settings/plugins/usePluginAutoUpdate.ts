/**
 * usePluginAutoUpdate — 市场自动更新策略与更新操作
 *
 * 封装读取/保存策略、检查更新、全部升级与加载态，组件只负责渲染。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** 平台 shell 类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 自动更新模式 */
export type AutoUpdateMode = 'off' | 'notify' | 'auto';

/** 后端更新行 */
export type MarketplaceUpdateRow = {
	marketplaceName: string;
	pluginName: string;
	scope: 'user' | 'project';
	from: string;
	to: string;
};

/** 最近一次自动更新状态 */
export type AutoUpdateStatus = {
	mode: AutoUpdateMode;
	checkedAt: number;
	updates: MarketplaceUpdateRow[];
	upgraded: MarketplaceUpdateRow[];
	failedCount: number;
} | null;

/** 提示条 */
export type AutoUpdateNotice = { kind: 'success' | 'error' | 'info'; text: string } | null;

/** hook 入参 */
export interface UsePluginAutoUpdateOptions {
	/** 平台 shell */
	shell: ShellApi | null;
	/** 升级完成后的刷新回调 */
	onApplied?: () => void;
	/** 翻译函数 */
	t: (key: string, params?: Record<string, string | number | boolean | undefined>) => string;
}

/** hook 返回值 */
export interface UsePluginAutoUpdateResult {
	/** 当前模式 */
	mode: AutoUpdateMode;
	/** 最近一次后台执行状态 */
	status: AutoUpdateStatus;
	/** 可用更新 */
	rows: MarketplaceUpdateRow[];
	/** 初次读取中 */
	loading: boolean;
	/** 保存策略中 */
	saving: boolean;
	/** 检查更新中 */
	checking: boolean;
	/** 全部升级中 */
	upgrading: boolean;
	/** 提示条 */
	notice: AutoUpdateNotice;
	/** 切换模式 */
	changeMode: (next: AutoUpdateMode) => Promise<void>;
	/** 检查更新 */
	check: () => Promise<void>;
	/** 升级全部 */
	upgradeAll: () => Promise<void>;
}

/**
 * 自动更新状态 hook。
 * @param options shell/回调/翻译
 * @returns 状态与操作
 */
export function usePluginAutoUpdate(options: UsePluginAutoUpdateOptions): UsePluginAutoUpdateResult {
	const { shell, onApplied, t } = options;
	const [mode, setMode] = useState<AutoUpdateMode>('notify');
	const [status, setStatus] = useState<AutoUpdateStatus>(null);
	const [rows, setRows] = useState<MarketplaceUpdateRow[]>([]);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [checking, setChecking] = useState(false);
	const [upgrading, setUpgrading] = useState(false);
	const [notice, setNotice] = useState<AutoUpdateNotice>(null);
	const mountedRef = useRef(true);

	// info 卸载时忽略迟到的异步结果
	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	/** 读取当前策略与最近状态 */
	const load = useCallback(async () => {
		if (!shell) {
			setLoading(false);
			return;
		}
		setLoading(true);
		try {
			const result = (await shell.invoke('plugins:getAutoUpdate')) as {
				ok?: boolean;
				mode?: AutoUpdateMode;
				status?: AutoUpdateStatus;
			};
			if (!mountedRef.current) {
				return;
			}
			if (result?.ok) {
				setMode(result.mode === 'off' || result.mode === 'auto' ? result.mode : 'notify');
				setStatus(result.status ?? null);
				setRows(result.status?.updates ?? []);
			}
		} catch (error) {
			if (mountedRef.current) {
				setNotice({ kind: 'error', text: error instanceof Error ? error.message : t('settings.plugins.loadFailed') });
			}
		} finally {
			if (mountedRef.current) {
				setLoading(false);
			}
		}
	}, [shell, t]);

	// info 最新加载函数引用（避免 effect 依赖回调反复触发）
	const loadRef = useRef(load);
	loadRef.current = load;

	// info shell 变化时重新读取
	useEffect(() => {
		void loadRef.current();
	}, [shell]);

	/** 切换策略 */
	const changeMode = useCallback(
		async (next: AutoUpdateMode) => {
			if (!shell || saving || next === mode) {
				return;
			}
			setSaving(true);
			setNotice(null);
			try {
				const result = (await shell.invoke('plugins:setAutoUpdate', { mode: next })) as {
					ok?: boolean;
					error?: string;
				};
				if (!mountedRef.current) {
					return;
				}
				if (!result?.ok) {
					setNotice({ kind: 'error', text: result?.error || t('settings.plugins.operationFailed') });
					return;
				}
				setMode(next);
				setNotice({ kind: 'success', text: t('settings.plugins.autoUpdateSaved') });
			} catch (error) {
				if (mountedRef.current) {
					setNotice({ kind: 'error', text: error instanceof Error ? error.message : t('settings.plugins.operationFailed') });
				}
			} finally {
				if (mountedRef.current) {
					setSaving(false);
				}
			}
		},
		[mode, saving, shell, t],
	);

	/** 检查更新 */
	const check = useCallback(async () => {
		if (!shell || checking) {
			return;
		}
		setChecking(true);
		setNotice(null);
		try {
			const result = (await shell.invoke('plugins:checkUpdates')) as {
				ok?: boolean;
				error?: string;
				rows?: MarketplaceUpdateRow[];
			};
			if (!mountedRef.current) {
				return;
			}
			if (!result?.ok) {
				setNotice({ kind: 'error', text: result?.error || t('settings.plugins.operationFailed') });
				return;
			}
			const nextRows = Array.isArray(result.rows) ? result.rows : [];
			setRows(nextRows);
			setNotice({
				kind: nextRows.length > 0 ? 'info' : 'success',
				text:
					nextRows.length > 0
						? t('settings.plugins.updatesAvailable', { count: String(nextRows.length) })
						: t('settings.plugins.noUpdates'),
			});
		} catch (error) {
			if (mountedRef.current) {
				setNotice({ kind: 'error', text: error instanceof Error ? error.message : t('settings.plugins.operationFailed') });
			}
		} finally {
			if (mountedRef.current) {
				setChecking(false);
			}
		}
	}, [checking, shell, t]);

	/** 升级全部可用更新 */
	const upgradeAll = useCallback(async () => {
		if (!shell || upgrading) {
			return;
		}
		setUpgrading(true);
		setNotice(null);
		try {
			const result = (await shell.invoke('plugins:upgradeAll')) as {
				ok?: boolean;
				error?: string;
				upgraded?: MarketplaceUpdateRow[];
				failed?: Array<{ row: MarketplaceUpdateRow; error: string }>;
			};
			if (!mountedRef.current) {
				return;
			}
			if (!result?.ok) {
				setNotice({ kind: 'error', text: result?.error || t('settings.plugins.operationFailed') });
				return;
			}
			const upgradedCount = Array.isArray(result.upgraded) ? result.upgraded.length : 0;
			const failedCount = Array.isArray(result.failed) ? result.failed.length : 0;
			setNotice({
				kind: failedCount > 0 ? 'error' : 'success',
				text:
					failedCount > 0
						? t('settings.plugins.upgradeAllPartial', { upgraded: String(upgradedCount), failed: String(failedCount) })
						: t('settings.plugins.upgradeAllDone', { count: String(upgradedCount) }),
			});
			setRows([]);
			onApplied?.();
			await loadRef.current();
		} catch (error) {
			if (mountedRef.current) {
				setNotice({ kind: 'error', text: error instanceof Error ? error.message : t('settings.plugins.operationFailed') });
			}
		} finally {
			if (mountedRef.current) {
				setUpgrading(false);
			}
		}
	}, [onApplied, shell, t, upgrading]);

	return { mode, status, rows, loading, saving, checking, upgrading, notice, changeMode, check, upgradeAll };
}
