/**
 * internal-URL 会话资源提供方适配器：把 yuna 子系统适配为
 * agent:// / proc:// / history:// handler 的数据源缝。
 *
 * 装配侧按线程构造并注入（进程级注册，每轮装配覆盖）：
 * - agent:// ← 子代理注册表（subAgentRegistry）
 * - proc:// ← 异步任务管理器（IdeAsyncJobManagerCore）
 * - history:// ← 会话快照访问器（chatRpc 侧注入）
 */
import { toSubAgentTaskView, type SubAgentRegistry } from './subAgentCore';
import type { IdeAsyncJob, IdeAsyncJobManagerCore } from './asyncJobManagerCore';
import type { SubAgentRecordProvider, IdeAgentTaskView } from './ideAgentUrlCore';
import type { AsyncJobControlProvider, IdeAsyncJobView } from './ideProcUrlCore';
import type { HistoryRecordProvider, IdeHistoryThread, IdeHistoryMessage } from './ideHistoryUrlCore';

/**
 * 子代理记录提供方（按线程绑定注册表）。
 * @param registry 子代理注册表
 * @param threadId 线程 id
 * @returns agent:// 数据源
 */
export function createSubAgentRecordProvider(registry: SubAgentRegistry, threadId: string): SubAgentRecordProvider {
	return {
		/** 当前线程的任务视图列表 */
		listTasks(): IdeAgentTaskView[] {
			return registry.list(threadId).map((task) => {
				const view = toSubAgentTaskView(task);
				return {
					id: view.id,
					title: view.prompt.split('\n')[0]?.slice(0, 60) || view.id,
					status: view.status,
					result: view.result,
					// info 运行中实时输出（进度视图兜底源）
					liveOutput: task.liveOutput,
					// info 墓碑/被取代标记（读路径给 superseded 横幅）
					superseded: task.status === 'stopped',
					// info 只读会话标记透传（只读聚焦会话任务为 true）
					...(view.readOnly === true ? { readOnly: true } : {}),
				};
			});
		},
		/** 按 id 查任务视图 */
		getTask(taskId: string): IdeAgentTaskView | undefined {
			const task = registry.get(taskId);
			if (!task) return undefined;
			const view = toSubAgentTaskView(task);
			return {
				id: view.id,
				title: view.prompt.split('\n')[0]?.slice(0, 60) || view.id,
				status: view.status,
				result: view.result,
				liveOutput: task.liveOutput,
				superseded: task.status === 'stopped',
				// info 只读会话标记透传（只读聚焦会话任务为 true）
				...(view.readOnly === true ? { readOnly: true } : {}),
			};
		},
	};
}

/**
 * 异步任务控制提供方（绑定任务管理器）。
 * @param manager 任务管理器
 * @returns proc:// 数据源
 */
export function createAsyncJobControlProvider(manager: IdeAsyncJobManagerCore): AsyncJobControlProvider {
	/** 任务条目 → 视图 */
	const toView = (job: IdeAsyncJob): IdeAsyncJobView => ({
		id: job.id,
		title: job.label,
		status: job.status,
		summary: job.resultText ?? job.errorText,
	});
	return {
		/** 全部任务视图 */
		listJobs(): IdeAsyncJobView[] {
			return manager.list().map(toView);
		},
		/** 按 id 查任务视图 */
		getJob(jobId: string): IdeAsyncJobView | undefined {
			const job = manager.get(jobId);
			return job ? toView(job) : undefined;
		},
		/** 终止任务 */
		killJob(jobId: string): boolean {
			return manager.cancel(jobId);
		},
		/** 向任务写 stdin：yuna 异步任务为内部 Promise 编排，无 stdin 通道 */
		sendStdin(): boolean {
			return false;
		},
	};
}

/** 会话快照访问器（chatRpc 侧适配注入；避免本模块反向依赖 chatRpc 大文件） */
export interface IdeHistorySnapshotAccessor {
	/** 线程列表（含标题与时间戳） */
	listThreads(): IdeHistoryThread[];
	/** 单线程消息（含 status 标注） */
	getMessages(threadId: string): IdeHistoryMessage[] | undefined;
	/** 当前焦点线程 id */
	getCurrentThreadId(): string | undefined;
	/** 单线程磁盘 JSONL 会话文件路径（磁盘回退/locate 数据源） */
	getSessionFile?(threadId: string): string | undefined;
}

/**
 * 历史记录提供方（绑定会话快照访问器）。
 * @param accessor 快照访问器
 * @returns history:// 数据源
 */
export function createHistoryRecordProvider(accessor: IdeHistorySnapshotAccessor): HistoryRecordProvider {
	return {
		listThreads: () => accessor.listThreads(),
		getMessages: (threadId) => accessor.getMessages(threadId),
		getCurrentThreadId: () => accessor.getCurrentThreadId(),
		...(accessor.getSessionFile ? { getSessionFile: (threadId: string) => accessor.getSessionFile?.(threadId) } : {}),
	};
}
