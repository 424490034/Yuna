/**
 * usePluginInstallJob — 插件安装任务轮询与取消
 *
 * 与 plugins:startInstall / plugins:installJob / plugins:cancelInstall 协作：
 *   1. start 发起安装并拿到 jobId
 *   2. 轮询任务状态直到终态，终态成功回调刷新面板
 *   3. cancel 仅对运行中任务生效；重试沿用上次入参
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** 平台 shell 类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 安装任务阶段 */
export type PluginInstallJobPhase =
	| 'queued'
	| 'resolving'
	| 'materializing'
	| 'verifying'
	| 'awaiting-build-approval'
	| 'writing'
	| 'activating'
	| 'done';

/** 安装任务状态 */
export type PluginInstallJobStatus = 'running' | 'succeeded' | 'failed' | 'cancelled';

/** 等待放行的构建脚本 */
export type PluginBuildApprovalAsk = {
	pluginName: string;
	scripts: Array<{ name: string; command: string }>;
};

/** 安装任务视图（后端字段子集） */
export type PluginInstallJobView = {
	id: string;
	marketplaceName: string | null;
	pluginName: string;
	scope: 'user' | 'project';
	status: PluginInstallJobStatus;
	phase: PluginInstallJobPhase;
	error?: string;
	rollback?: 'old-version-kept';
	cancelRequested: boolean;
	buildApproval?: PluginBuildApprovalAsk;
	startedAt: number;
	finishedAt?: number;
};

/** 发起安装入参 */
export type PluginInstallStartParams = {
	marketplaceName?: string;
	pluginName: string;
	scope: 'user' | 'project';
	trust?: boolean;
};

/** hook 入参 */
export interface UsePluginInstallJobOptions {
	/** 平台 shell */
	shell: ShellApi | null;
	/** 任务成功后的刷新回调 */
	onSucceeded?: () => void;
}

/** 轮询间隔（毫秒） */
const POLL_INTERVAL_MS = 400;

/** hook 返回值 */
export interface UsePluginInstallJobResult {
	/** 当前任务 */
	job: PluginInstallJobView | null;
	/** 最近一次发起入参（用于按插件显示 loading） */
	activeParams: PluginInstallStartParams | null;
	/** 是否正在发起请求 */
	starting: boolean;
	/** 是否正在取消 */
	cancelling: boolean;
	/** 是否有安装进行中 */
	running: boolean;
	/** 发起安装 */
	start: (params: PluginInstallStartParams) => Promise<void>;
	/** 取消当前任务 */
	cancel: () => Promise<void>;
	/** 回应构建放行确认 */
	answerBuildApproval: (decision: 'allow' | 'deny', remember: boolean) => Promise<void>;
	/** 以相同入参重试 */
	retry: () => Promise<void>;
}

/**
 * 插件安装任务 hook。
 * @param options shell 与成功回调
 * @returns 任务状态与操作函数
 */
export function usePluginInstallJob(options: UsePluginInstallJobOptions): UsePluginInstallJobResult {
	const { shell } = options;
	const [job, setJob] = useState<PluginInstallJobView | null>(null);
	const [activeParams, setActiveParams] = useState<PluginInstallStartParams | null>(null);
	const [starting, setStarting] = useState(false);
	const [cancelling, setCancelling] = useState(false);
	const timerRef = useRef<number | null>(null);
	const mountedRef = useRef(true);
	const lastParamsRef = useRef<PluginInstallStartParams | null>(null);
	// info 发起安装同步进行中标记：starting 状态更新滞后，连点会在同一 tick 重复 start
	const startInFlightRef = useRef(false);
	const succeededRef = useRef(options.onSucceeded);
	succeededRef.current = options.onSucceeded;

	/** 停止轮询定时器 */
	const stopPolling = useCallback(() => {
		if (timerRef.current !== null) {
			window.clearTimeout(timerRef.current);
			timerRef.current = null;
		}
	}, []);

	/** 轮询任务直到终态 */
	const poll = useCallback(
		(jobId: string) => {
			stopPolling();
			const tick = async () => {
				if (!shell || !mountedRef.current) {
					return;
				}
				try {
					const result = (await shell.invoke('plugins:installJob', { jobId })) as {
						ok?: boolean;
						job?: PluginInstallJobView;
					};
					if (!mountedRef.current) {
						return;
					}
					if (!result?.ok || !result.job) {
						setJob(null);
						return;
					}
					setJob(result.job);
					if (result.job.status === 'succeeded') {
						succeededRef.current?.();
						return;
					}
					if (result.job.status !== 'running') {
						return;
					}
					timerRef.current = window.setTimeout(() => void tick(), POLL_INTERVAL_MS);
				} catch {
					if (mountedRef.current) {
						setJob(null);
					}
				}
			};
			timerRef.current = window.setTimeout(() => void tick(), POLL_INTERVAL_MS);
		},
		[shell, stopPolling],
	);

	/** 发起安装 */
	const start = useCallback(
		async (params: PluginInstallStartParams) => {
			if (!shell || starting || startInFlightRef.current) {
				return;
			}
			startInFlightRef.current = true;
			lastParamsRef.current = params;
			setActiveParams(params);
			setStarting(true);
			setCancelling(false);
			try {
				const result = (await shell.invoke('plugins:startInstall', params)) as {
					ok?: boolean;
					error?: string;
					job?: PluginInstallJobView;
				};
				if (!mountedRef.current) {
					return;
				}
				if (!result?.ok || !result.job) {
					setJob({
						id: '',
						marketplaceName: params.marketplaceName ?? null,
						pluginName: params.pluginName,
						scope: params.scope,
						status: 'failed',
						phase: 'queued',
						error: result?.error ?? 'plugin-install-failed',
						cancelRequested: false,
						startedAt: Date.now(),
						finishedAt: Date.now(),
					});
					return;
				}
				setJob(result.job);
				if (result.job.status === 'running') {
					poll(result.job.id);
				}
			} catch (error) {
				if (mountedRef.current) {
					setJob({
						id: '',
						marketplaceName: params.marketplaceName ?? null,
						pluginName: params.pluginName,
						scope: params.scope,
						status: 'failed',
						phase: 'queued',
						error: error instanceof Error ? error.message : 'plugin-install-failed',
						cancelRequested: false,
						startedAt: Date.now(),
						finishedAt: Date.now(),
					});
				}
			} finally {
				startInFlightRef.current = false;
				if (mountedRef.current) {
					setStarting(false);
				}
			}
		},
		[poll, shell, starting],
	);

	/** 取消当前任务 */
	const cancel = useCallback(async () => {
		if (!shell || !job || job.status !== 'running' || cancelling) {
			return;
		}
		setCancelling(true);
		try {
			await shell.invoke('plugins:cancelInstall', { jobId: job.id });
		} finally {
			if (mountedRef.current) {
				setCancelling(false);
			}
		}
	}, [cancelling, job, shell]);

	/** 以相同入参重试 */
	const retry = useCallback(async () => {
		const params = lastParamsRef.current;
		if (!params) {
			return;
		}
		await start(params);
	}, [start]);

	/** 回应构建放行确认：唤醒挂起任务，轮询继续 */
	const answerBuildApproval = useCallback(
		async (decision: 'allow' | 'deny', remember: boolean) => {
			if (!shell || !job || job.phase !== 'awaiting-build-approval') {
				return;
			}
			await shell.invoke('plugins:answerBuildApproval', { jobId: job.id, decision, remember });
		},
		[job, shell],
	);

	// info 卸载时清理轮询并标记已卸载
	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			if (timerRef.current !== null) {
				window.clearTimeout(timerRef.current);
				timerRef.current = null;
			}
		};
	}, []);

	const running = starting || job?.status === 'running';
	return { job, activeParams, starting, cancelling, running, start, cancel, answerBuildApproval, retry };
}
