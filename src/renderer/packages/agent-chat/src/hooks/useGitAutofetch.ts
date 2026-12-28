/**
 * Git 自动抓取（autofetch）：窗口聚焦时按固定周期在后台静默 fetch，
 * 期间不触发 SCM 进度条、不弹错误提示（失败仅记入 Git 日志），不打扰用户当前操作。
 *
 * 开关语义与编辑器内建一致（关闭 / 全部仓库 / 仅当前仓库），默认关闭、默认周期 180s；
 * 配置持久化在本地存储，不随工作区切换丢失。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readLocal, writeLocal } from '../utils/localStore';

type Shell = NonNullable<Window['yunaShell']>;

/**
 * 自动抓取作用域：
 * - off：关闭（默认）
 * - all：所有已登记的仓库根键都抓取
 * - current：仅抓取当前激活的仓库根键
 */
export type GitAutofetchMode = 'off' | 'all' | 'current';

/** 自动抓取配置 */
export interface GitAutofetchConfig {
	/** 抓取作用域 */
	mode: GitAutofetchMode;
	/** 抓取周期（秒，下限 60s） */
	intervalSec: number;
}

const STORAGE_KEY = 'yuna.git.autofetch';

/** 默认配置：关闭 + 180 秒周期 */
export const DEFAULT_AUTOFETCH: GitAutofetchConfig = { mode: 'off', intervalSec: 180 };

/** 抓取周期下限（秒），防止配置过小导致频繁网络请求 */
export const MIN_AUTOFETCH_INTERVAL_SEC = 60;

/** 合法作用域集合（非法值回退关闭） */
const AUTOFETCH_MODES: GitAutofetchMode[] = ['off', 'all', 'current'];

/** 读取已持久化的自动抓取配置（非法值回退默认） */
export function readAutofetchConfig(): GitAutofetchConfig {
	const raw = readLocal<Partial<GitAutofetchConfig> & { enabled?: boolean }>(STORAGE_KEY, {});
	return {
		mode:
			typeof raw?.mode === 'string' && AUTOFETCH_MODES.includes(raw.mode as GitAutofetchMode)
				? (raw.mode as GitAutofetchMode)
				: DEFAULT_AUTOFETCH.mode,
		intervalSec:
			typeof raw?.intervalSec === 'number' && raw.intervalSec >= MIN_AUTOFETCH_INTERVAL_SEC
				? Math.floor(raw.intervalSec)
				: DEFAULT_AUTOFETCH.intervalSec,
	};
}

/** 持久化自动抓取配置 */
export function writeAutofetchConfig(config: GitAutofetchConfig): void {
	writeLocal(STORAGE_KEY, config);
}

/**
 * 依据作用域解析本轮实际要抓取的根键列表。
 * 关闭时返回空数组；仅当前仓库时只取活动根键；全部仓库时含主项目与全部参考项目。
 */
export function resolveAutofetchRoots(params: {
	mode: GitAutofetchMode;
	activeRootKey?: string | null;
	referenceRootKeys?: string[];
}): string[] {
	const { mode, activeRootKey, referenceRootKeys } = params;
	if (mode === 'off') {
		return [];
	}
	if (mode === 'current') {
		return activeRootKey ? [activeRootKey] : [];
	}
	// info 全部仓库：主项目 + 全部参考项目根键（去重，主项目优先）
	return Array.from(new Set(['main', ...(referenceRootKeys ?? [])]));
}

/** 自动抓取入参 */
export interface UseGitAutofetchParams {
	shell: Shell | undefined;
	/** 当前工作区（缺省不抓取） */
	workspace: string | null | undefined;
	/** 当前激活的仓库根键（供 current 作用域使用） */
	activeRootKey?: string | null;
	/** 已登记的参考项目根键（供 all 作用域使用） */
	referenceRootKeys?: string[];
	/** 抓取成功后触发的状态刷新（刷新分支徽标与提交画布） */
	onFetched?: () => void | Promise<unknown>;
}

/** 自动抓取 hook：返回当前配置与配置 setter（变更即持久化并重排定时器） */
export function useGitAutofetch(params: UseGitAutofetchParams): {
	config: GitAutofetchConfig;
	setMode: (mode: GitAutofetchMode) => void;
	setIntervalSec: (sec: number) => void;
} {
	const { shell, workspace, activeRootKey, referenceRootKeys, onFetched } = params;
	const [config, setConfig] = useState<GitAutofetchConfig>(() => readAutofetchConfig());
	// info 设置页与运行态可能在不同窗口：订阅偏好变更广播，当前 hook 无需重载即可跟随
	useEffect(() => {
		const syncFromPreferences = () => {
			const next = readAutofetchConfig();
			setConfig((prev) =>
				prev.mode === next.mode && prev.intervalSec === next.intervalSec ? prev : next
			);
		};
		window.addEventListener('storage', syncFromPreferences);
		window.addEventListener('STORAGE', syncFromPreferences);
		return () => {
			window.removeEventListener('storage', syncFromPreferences);
			window.removeEventListener('STORAGE', syncFromPreferences);
		};
	}, []);
	// info 抓取进行中的根键集合：避免慢网络下同根周期叠加
	const inFlightRef = useRef<Set<string>>(new Set());
	// info 回调引用化，避免每次渲染重排定时器
	const onFetchedRef = useRef(onFetched);
	onFetchedRef.current = onFetched;
	// info 根键列表按内容做稳定引用：外部数组每次渲染新建，直接入依赖会导致定时器无谓重排
	const refKeysSignature = (referenceRootKeys ?? []).join(',');
	const refKeys = useMemo(
		() => (refKeysSignature ? refKeysSignature.split(',') : []),
		[refKeysSignature]
	);
	const activeKey = activeRootKey ?? '';

	/** 解析本轮要抓取的根键（复用纯函数） */
	const resolveRoots = useCallback(
		(): string[] =>
			resolveAutofetchRoots({
				mode: config.mode,
				activeRootKey: activeKey,
				referenceRootKeys: refKeys,
			}),
		[config.mode, activeKey, refKeys]
	);

	/** 对单个根键执行一次静默抓取（失败静默：仅由主进程写入 Git 日志） */
	const fetchRoot = useCallback(
		async (rootKey: string) => {
			if (!shell || inFlightRef.current.has(rootKey)) {
				return;
			}
			inFlightRef.current.add(rootKey);
			try {
				await shell.invoke('git:fetch', rootKey, { silent: true });
				await onFetchedRef.current?.();
			} catch {
				// 静默抓取失败不打扰用户（可经 Git 日志面板回看）
			} finally {
				inFlightRef.current.delete(rootKey);
			}
		},
		[shell]
	);

	/** 执行一轮静默抓取（按作用域覆盖对应根键） */
	const runFetch = useCallback(async () => {
		if (!shell || !workspace) {
			return;
		}
		const roots = resolveRoots();
		await Promise.all(roots.map((rootKey) => fetchRoot(rootKey)));
	}, [shell, workspace, resolveRoots, fetchRoot]);

	// info 周期定时器：仅在启用且有工作区时建立；窗口失焦时跳过本轮（聚焦后补一轮）
	useEffect(() => {
		if (config.mode === 'off' || !shell || !workspace) {
			return;
		}
		const tick = () => {
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
				return;
			}
			void runFetch();
		};
		const timer = window.setInterval(
			tick,
			Math.max(MIN_AUTOFETCH_INTERVAL_SEC, config.intervalSec) * 1000
		);
		return () => window.clearInterval(timer);
	}, [config.mode, config.intervalSec, shell, workspace, runFetch]);

	// 窗口重新获得焦点时补抓一次（长时间挂起后回到窗口的用户优先看到最新远端状态）
	useEffect(() => {
		if (config.mode === 'off' || !shell || !workspace) {
			return;
		}
		const onFocus = () => {
			void runFetch();
		};
		window.addEventListener('focus', onFocus);
		return () => window.removeEventListener('focus', onFocus);
	}, [config.mode, shell, workspace, runFetch]);

	/** 切换抓取作用域（立即持久化） */
	const setMode = useCallback((mode: GitAutofetchMode) => {
		setConfig((prev) => {
			if (prev.mode === mode) {
				return prev;
			}
			const next = { ...prev, mode };
			writeAutofetchConfig(next);
			return next;
		});
	}, []);

	/** 调整抓取周期（秒，下限 60s，立即持久化） */
	const setIntervalSec = useCallback((sec: number) => {
		setConfig((prev) => {
			const next = {
				...prev,
				intervalSec:
					typeof sec === 'number' && sec >= MIN_AUTOFETCH_INTERVAL_SEC
						? Math.floor(sec)
						: prev.intervalSec,
			};
			writeAutofetchConfig(next);
			return next;
		});
	}, []);

	return useMemo(
		() => ({ config, setMode, setIntervalSec }),
		[config, setMode, setIntervalSec]
	);
}
