/**
 * pluginInstallJobs — 插件安装任务表（进度阶段 + 取消 + 终态原因 + 回滚提示）
 *
 * 真实安装由服务层注入 runner，本模块只负责：
 *   1. 任务生命周期与阶段广播（queued → resolving → materializing → verifying → writing → done）
 *   2. 同键运行中任务复用（避免重复点击触发并发安装）
 *   3. 取消信号透传与终态归类（succeeded / failed / cancelled）
 *   4. 失败时依据安装前是否存在旧版本给出“旧版本已保留”提示
 */
import { randomUUID } from 'node:crypto';
import { resolvePluginInstallError } from './pluginInstallGuardCore';
import { registerDshHostJob, releaseDshHostJob } from './cordis/services/dshHostProcess';

import {
	abortPluginBuildApproval,
	requestPluginBuildApproval,
	resolvePluginBuildApproval,
	type PluginBuildApprovalAnswer,
	type PluginBuildApprovalAsk,
} from './pluginBuildApprovalGate';

/** 安装阶段（供 UI 展示进度） */
export type PluginInstallJobPhase =
	| 'queued'
	| 'resolving'
	| 'materializing'
	| 'verifying'
	| 'awaiting-build-approval'
	| 'building'
	| 'writing'
	| 'activating'
	| 'done';

/** 任务终态 */
export type PluginInstallJobStatus = 'running' | 'succeeded' | 'failed' | 'cancelled';

/** 安装任务入参（市场安装或本地目录直装） */
export interface PluginInstallJobParams {
	/** 市场名（本地目录直装为空） */
	marketplaceName?: string;
	/** 插件名（本地目录直装时为源目录） */
	pluginName: string;
	/** 安装域 */
	scope: 'user' | 'project';
	/** 工作区根（project 域） */
	workspaceRoot?: string | null;
	/** 调用窗口 id（项目插件根按窗口解析） */
	yunaWinId?: string;
	/** 用户已确认未信任签名来源 */
	allowUntrusted?: boolean;
}

/** 安装任务快照 */
export interface PluginInstallJob {
	/** 任务 id */
	id: string;
	/** 市场名 */
	marketplaceName: string | null;
	/** 插件名 */
	pluginName: string;
	/** 安装域 */
	scope: 'user' | 'project';
	/** 当前状态 */
	status: PluginInstallJobStatus;
	/** 当前阶段 */
	phase: PluginInstallJobPhase;
	/** 失败原因（成功/取消时为空） */
	error?: string;
	/** 失败可读原因（已知错误码映射；未知错误与 error 一致） */
	errorReason?: string;
	/** 回滚提示（失败/取消且安装前已有旧版本） */
	rollback?: 'old-version-kept';
	/** 是否已请求取消 */
	cancelRequested: boolean;
	/** 安装前是否已有旧版本（失败回滚提示依据） */
	hadPreviousInstall: boolean;
	/** 等待用户放行的构建脚本（仅 awaiting-build-approval 阶段有值） */
	buildApproval?: PluginBuildApprovalAsk;
	/** 开始时间 */
	startedAt: number;
	/** 结束时间 */
	finishedAt?: number;
}

/** runner 上下文 */
export interface PluginInstallJobRunnerContext {
	/** 取消信号（阶段边界检查） */
	signal: AbortSignal;
	/** 上报阶段 */
	onPhase: (phase: PluginInstallJobPhase) => void;
	/**
	 * 请求构建放行（挂起任务直到用户决策）
	 *
	 * @param ask 待执行脚本证据
	 * @returns 用户选择（任务被取消时回落为拒绝）
	 */
	requestBuildApproval: (ask: PluginBuildApprovalAsk) => Promise<PluginBuildApprovalAnswer>;
}

/** 服务层注入能力 */
export interface PluginInstallJobProviders {
	/** 执行真实安装（抛错即失败） */
	runner: (params: PluginInstallJobParams, ctx: PluginInstallJobRunnerContext) => Promise<void>;
	/** 安装前是否已有旧版本 */
	hasPreviousInstall: (params: PluginInstallJobParams) => Promise<boolean>;
	/** 终态回调（刷新运行态/广播面板） */
	onSettled?: (job: PluginInstallJob) => void;
}

/** 任务历史上限（避免无限增长） */
const MAX_JOBS = 20;

/** 模块级服务提供者 */
let providers: PluginInstallJobProviders | null = null;

/** 任务表（id → 任务） */
const jobs = new Map<string, PluginInstallJob>();

/** 取消控制器（id → controller） */
const controllers = new Map<string, AbortController>();

/** 运行中任务的键索引（键 → id） */
const runningKeys = new Map<string, string>();

/** 注册服务提供者（由服务层初始化调用） */
export function configurePluginInstallJobProviders(next: PluginInstallJobProviders): void {
	providers = next;
}

/** 任务入参 → 复用键 */
function jobKeyOf(params: PluginInstallJobParams): string {
	return `${params.marketplaceName ?? 'local'}:${params.pluginName}:${params.scope}`;
}

/** 返回任务快照（防止外部修改内部状态） */
function snapshot(job: PluginInstallJob): PluginInstallJob {
	return { ...job };
}

/** 淘汰最旧的已结束任务 */
function evictFinishedJobs(): void {
	if (jobs.size < MAX_JOBS) {
		return;
	}
	const finished = [...jobs.values()]
		.filter((job) => job.status !== 'running')
		.sort((left, right) => left.startedAt - right.startedAt);
	while (jobs.size >= MAX_JOBS && finished.length > 0) {
		const oldest = finished.shift();
		if (oldest) {
			jobs.delete(oldest.id);
		}
	}
}

/**
 * 启动安装任务；同键运行中任务直接复用。
 * @param params 安装入参
 * @returns 任务快照
 */
export function startPluginInstallJob(params: PluginInstallJobParams): PluginInstallJob {
	if (!providers) {
		throw new Error('plugin-install-job-provider-not-configured');
	}
	const key = jobKeyOf(params);
	const runningId = runningKeys.get(key);
	if (runningId) {
		const running = jobs.get(runningId);
		if (running && running.status === 'running') {
			return snapshot(running);
		}
		runningKeys.delete(key);
	}
	evictFinishedJobs();
	const id = randomUUID();
	const controller = new AbortController();
	const job: PluginInstallJob = {
		id,
		marketplaceName: params.marketplaceName ?? null,
		pluginName: params.pluginName,
		scope: params.scope,
		status: 'running',
		phase: 'queued',
		cancelRequested: false,
		hadPreviousInstall: false,
		startedAt: Date.now(),
	};
	jobs.set(id, job);
	controllers.set(id, controller);
	runningKeys.set(key, id);

	let resolveDshDone: (outcome: { status: 'completed' | 'killed' | 'failed'; detail?: string }) => void = () => undefined;
	const dshDone = new Promise<{ status: 'completed' | 'killed' | 'failed'; detail?: string }>((resolve) => {
		resolveDshDone = resolve;
	});
	const dshJob = registerDshHostJob({
		kind: 'plugin-install',
		label: `安装插件 ${params.pluginName}`,
		cancel: () => controller.abort(),
		done: dshDone,
	});

	void (async () => {
		const activeProviders: PluginInstallJobProviders = providers;
		try {
			job.hadPreviousInstall = await activeProviders.hasPreviousInstall(params);
			if (controller.signal.aborted) {
				throw new Error('install-cancelled');
			}
			await activeProviders.runner(params, {
				signal: controller.signal,
				onPhase: (phase) => {
					if (!controller.signal.aborted) {
						job.phase = phase;
					}
				},
				requestBuildApproval: async (ask) => {
					// info 挂起前先切到确认阶段：UI 据此渲染确认卡
					if (!controller.signal.aborted) {
						job.phase = 'awaiting-build-approval';
						job.buildApproval = { pluginName: ask.pluginName, scripts: [...ask.scripts] };
					}
					const answer = await requestPluginBuildApproval(id, ask);
					delete job.buildApproval;
					// info 应答后切到构建阶段：UI/驱动据此区分「等确认」与「构建执行中」，
					//      否则构建耗时期间快照仍停留 awaiting-build-approval，确认卡被误判为未应答
					if (!controller.signal.aborted) {
						job.phase = 'building';
					}
					return answer;
				},
			});
			job.status = 'succeeded';
			job.phase = 'done';
			job.finishedAt = Date.now();
			resolveDshDone({ status: 'completed' });
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			const cancelled = controller.signal.aborted || message === 'install-cancelled';
			job.status = cancelled ? 'cancelled' : 'failed';
			if (!cancelled) {
				job.error = message;
				// info 已知错误码映射为可读原因，未知错误保留原文
				job.errorReason = resolvePluginInstallError(error).reason;
			}
			job.finishedAt = Date.now();
			resolveDshDone({
				status: cancelled ? 'killed' : 'failed',
				...(cancelled ? {} : { detail: message }),
			});
			if (job.hadPreviousInstall) {
				job.rollback = 'old-version-kept';
			}
		} finally {
			// info 任务结束必定回收挂起项，避免确认卡残留悬挂 Promise
			abortPluginBuildApproval(id);
			delete job.buildApproval;
			controllers.delete(id);
			runningKeys.delete(key);
			try {
				activeProviders.onSettled?.(snapshot(job));
			} catch {
				// info 终态回调失败不影响任务结果
			}
			releaseDshHostJob(dshJob?.id);
		}
	})();

	return snapshot(job);
}

/** 读取任务快照（不存在返回 null） */
export function getPluginInstallJob(id: string): PluginInstallJob | null {
	const job = jobs.get(id);
	return job ? snapshot(job) : null;
}

/** 列出任务（新任务在前） */
export function listPluginInstallJobs(): PluginInstallJob[] {
	return [...jobs.values()].map(snapshot).sort((left, right) => right.startedAt - left.startedAt);
}

/**
 * 请求取消任务。
 * @param id 任务 id
 * @returns 是否接受取消（仅运行中任务为 true）
 */
export function cancelPluginInstallJob(id: string): boolean {
	const job = jobs.get(id);
	const controller = controllers.get(id);
	if (!job || !controller || job.status !== 'running') {
		return false;
	}
	job.cancelRequested = true;
	// info 处于构建确认阶段时按拒绝唤醒，让任务走取消分支而不是永久挂起
	abortPluginBuildApproval(id);
	controller.abort();
	return true;
}

/**
 * 回应用户的构建放行决策（供 RPC 调用）
 * @param id 任务 id
 * @param decision 用户选择
 * @param remember 是否记住选择
 * @returns 是否存在等待中的确认
 */
export function answerPluginBuildApproval(
	id: string,
	decision: 'allow' | 'deny',
	remember: boolean,
): boolean {
	return resolvePluginBuildApproval(id, decision, remember);
}

/** 测试用：清空任务表与控制器 */
export function resetPluginInstallJobsForTest(): void {
	for (const controller of controllers.values()) {
		controller.abort();
	}
	jobs.clear();
	controllers.clear();
	runningKeys.clear();
	providers = null;
}
