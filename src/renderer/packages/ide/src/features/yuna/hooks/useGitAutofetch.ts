/**
 * Git 自动抓取（autofetch）：窗口聚焦时按固定周期在后台静默 fetch，
 * 期间不触发 SCM 进度条、不弹错误提示（失败仅记入 Git 日志），不打扰用户当前操作。
 *
 * 默认关闭、默认周期 180s；配置持久化在本地存储，不随工作区切换丢失。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readLocal, writeLocal } from '../utils/localStore';

type Shell = NonNullable<Window['yunaShell']>;

/** 自动抓取配置 */
export interface GitAutofetchConfig {
	/** 是否启用（默认关闭，与编辑器内建默认值一致） */
	enabled: boolean;
	/** 抓取周期（秒，下限 60s） */
	intervalSec: number;
}

const STORAGE_KEY = 'yuna.git.autofetch';

/** 默认配置：关闭 + 180 秒周期 */
export const DEFAULT_AUTOFETCH: GitAutofetchConfig = { enabled: false, intervalSec: 180 };

/** 抓取周期下限（秒），防止配置过小导致频繁网络请求 */
const MIN_INTERVAL_SEC = 60;

/** 读取已持久化的自动抓取配置（非法值回退默认） */
export function readAutofetchConfig(): GitAutofetchConfig {
	const raw = readLocal<Partial<GitAutofetchConfig>>(STORAGE_KEY, {});
	return {
		enabled: raw?.enabled === true,
		intervalSec:
			typeof raw?.intervalSec === 'number' && raw.intervalSec >= MIN_INTERVAL_SEC
				? Math.floor(raw.intervalSec)
				: DEFAULT_AUTOFETCH.intervalSec,
	};
}

/** 持久化自动抓取配置 */
export function writeAutofetchConfig(config: GitAutofetchConfig): void {
	writeLocal(STORAGE_KEY, config);
}

/** 自动抓取入参 */
export interface UseGitAutofetchParams {
	shell: Shell | undefined;
	/** 当前工作区（缺省不抓取） */
	workspace: string | null | undefined;
	/** 抓取成功后触发的状态刷新（刷新分支徽标与提交画布） */
	onFetched?: () => void | Promise<unknown>;
}

/** 自动抓取 hook：返回当前配置与开关 setter（变更即持久化并重排定时器） */
export function useGitAutofetch(params: UseGitAutofetchParams): {
	config: GitAutofetchConfig;
	setEnabled: (enabled: boolean) => void;
	setIntervalSec: (sec: number) => void;
} {
	const { shell, workspace, onFetched } = params;
	const [config, setConfig] = useState<GitAutofetchConfig>(() => readAutofetchConfig());
	// 抓取进行中标记：避免慢网络下周期叠加
	const inFlightRef = useRef(false);
	// 回调引用化，避免每次渲染重排定时器
	const onFetchedRef = useRef(onFetched);
	onFetchedRef.current = onFetched;

	/** 执行一次静默抓取（失败静默：仅由主进程写入 Git 日志） */
	const runFetch = useCallback(async () => {
		if (!shell || !workspace || inFlightRef.current) {
			return;
		}
		inFlightRef.current = true;
		try {
			await shell.invoke('git:fetch', 'main', { silent: true });
			await onFetchedRef.current?.();
		} catch {
			// 静默抓取失败不打扰用户（可经 Git 日志面板回看）
		} finally {
			inFlightRef.current = false;
		}
	}, [shell, workspace]);

	// 周期定时器：仅在启用且有工作区时建立；窗口失焦时跳过本轮（聚焦后补一轮）
	useEffect(() => {
		if (!config.enabled || !shell || !workspace) {
			return;
		}
		const tick = () => {
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
				return;
			}
			void runFetch();
		};
		const timer = window.setInterval(tick, Math.max(MIN_INTERVAL_SEC, config.intervalSec) * 1000);
		return () => window.clearInterval(timer);
	}, [config.enabled, config.intervalSec, shell, workspace, runFetch]);

	// 窗口重新获得焦点时补抓一次（长时间挂起后回到窗口的用户优先看到最新远端状态）
	useEffect(() => {
		if (!config.enabled || !shell || !workspace) {
			return;
		}
		const onFocus = () => {
			void runFetch();
		};
		window.addEventListener('focus', onFocus);
		return () => window.removeEventListener('focus', onFocus);
	}, [config.enabled, shell, workspace, runFetch]);

	/** 开关自动抓取（立即持久化） */
	const setEnabled = useCallback((enabled: boolean) => {
		setConfig((prev) => {
			const next = { ...prev, enabled };
			writeAutofetchConfig(next);
			return next;
		});
	}, []);

	/** 调整抓取周期（秒，下限 60s，立即持久化） */
	const setIntervalSec = useCallback((sec: number) => {
		setConfig((prev) => {
			const next = {
				...prev,
				intervalSec: typeof sec === 'number' && sec >= MIN_INTERVAL_SEC ? Math.floor(sec) : prev.intervalSec,
			};
			writeAutofetchConfig(next);
			return next;
		});
	}, []);

	return useMemo(() => ({ config, setEnabled, setIntervalSec }), [config, setEnabled, setIntervalSec]);
}
