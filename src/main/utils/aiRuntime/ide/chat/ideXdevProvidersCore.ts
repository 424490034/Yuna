/**
 * internal-URL 会话资源提供方适配器：把 yuna 子系统适配为
 * agent:// / proc:// / history:// handler 的数据源缝。
 *
 * 装配侧按线程构造并注入（进程级注册，每轮装配覆盖）：
 * - agent:// ← 子代理注册表（subAgentRegistry）
 * - proc:// ← 异步任务管理器（IdeAsyncJobManagerCore）+
 *   子代理注册表（job 外运行中 agent 枚举/终止）+
 *   守护进程常驻服务控制面（stdin/mode/stop 真实通道）
 * - history:// ← 会话快照访问器（chatRpc 侧注入）
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname as pathDirname } from 'node:path';

import { app } from 'electron';

import { StoreStorageKey } from '../../../../consts';
import { toSubAgentTaskView, type SubAgentRegistry, type SubAgentTask } from './subAgentCore';
import { AgentRegistryCore } from '../registry/agentRegistryCore';
import type { IdeAsyncJob, IdeAsyncJobManagerCore } from './asyncJobManagerCore';
import type { SubAgentRecordProvider, IdeAgentTaskView } from './ideAgentUrlCore';
import type {
	AsyncJobControlProvider,
	IdeAsyncJobView,
	IdeProcAgentView,
	IdeJobStreamView,
	IdeProcServiceView,
	ProcServiceControl,
} from './ideProcUrlCore';
import type { HistoryRecordProvider, IdeHistoryThread, IdeHistoryMessage } from './ideHistoryUrlCore';
import type { SessionEntry } from '../session/sessionEntriesCore';
import { resolveApprovalWaitersForAgent } from './agentInteractionCore';
import {
	defaultSubagentTranscriptRoot,
	updateSubagentInit,
} from './subagentInitStore';
import {
	getAgentTombstonePath,
	serializeTombstoneRecord,
} from './subagentTombstoneCore';
import { stripAnsiControlSequences } from '../terminal/ansiStripCore';
import { createDaemonClient } from '../services/daemon/daemonClient';
import {
	createServiceRegistryService,
	type ServiceRegistryService,
} from '../services/daemon/serviceRegistry';
import { resolveBrokerScriptPath } from '../services/daemon/brokerPath';
import { serviceLogLocation } from '../services/daemon/persistentServiceRunner';
import { resolveClientRuntimeDir } from '../services/daemon/daemonClient';
import { formatServiceStatus } from '../services/daemon/serviceRegistryCore';
import type { DaemonSnapshot } from '../services/daemon/protocolTypes';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';

/**
 * 子代理记录提供方（按线程绑定注册表）。
 * @param registry 子代理注册表
 * @param threadId 线程 id
 * @returns agent:// 数据源
 */
export function createSubAgentRecordProvider(registry: SubAgentRegistry, threadId: string): SubAgentRecordProvider {
	/**
	 * 任务 → 读视图投影（列表与单查共用）：
	 * 取代态仅「活跃且持有上一轮发布结果」时打标（终态/墓碑不携带）；
	 * 对话骨架非空时透出进度转录（空骨架不制造键）。
	 * @param task 子代理任务行
	 * @returns 读视图
	 */
	const toRecordView = (task: SubAgentTask): IdeAgentTaskView => {
		const view = toSubAgentTaskView(task);
		const superseded = ACTIVE_SUBAGENT_STATUSES.has(task.status) && task.result != null;
		return {
			id: view.id,
			title: view.prompt.split('\n')[0]?.slice(0, 60) || view.id,
			status: view.status,
			result: view.result,
			// info 运行中实时输出（进度视图兜底源）
			liveOutput: task.liveOutput,
			// info 取代态标记（读路径给取代横幅；仅活跃任务持有上轮发布结果时）
			...(superseded ? { superseded: true } : {}),
			// info 进度转录（对话骨架非空时透出；空骨架省略键）
			...(task.messages && task.messages.length > 0 ? { transcript: task.messages } : {}),
			// info 只读会话标记透传（只读聚焦会话任务为 true）
			...(view.readOnly === true ? { readOnly: true } : {}),
		};
	};
	return {
		/** 当前线程的任务视图列表 */
		listTasks(): IdeAgentTaskView[] {
			return registry.list(threadId).map((task) => toRecordView(task));
		},
		/** 按 id 查任务视图（读取与索引同作用域：跨线程任务不可达） */
		getTask(taskId: string): IdeAgentTaskView | undefined {
			const task = registry.list(threadId).find((item) => item.id === taskId);
			if (!task) return undefined;
			return toRecordView(task);
		},
	};
}

/** 子代理活跃状态集合（proc:// 视作「运行中 agent」的状态） */
const ACTIVE_SUBAGENT_STATUSES: ReadonlySet<SubAgentTask['status']> = new Set(['running', 'waiting_input']);

/** 应用用户数据目录（守护进程作用域根；app 未就绪时回落进程工作目录） */
function readUserDataDir(): string {
	try {
		return app.getPath('userData');
	} catch {
		return process.cwd();
	}
}

/**
 * 读取常驻服务能力开关（agent.serviceChannelEnabled；缺省关闭）。
 * 直接读设置 store，避免反向依赖会话装配大文件形成循环引用。
 */
function isServiceChannelEnabled(): boolean {
	try {
		const snapshot = getIdeYunaSettingsStore().get(
			StoreStorageKey.IdeYunaSettingsStore,
		) as Record<string, unknown> | undefined;
		const agent = snapshot?.agent as Record<string, unknown> | undefined;
		const legacy =
			agent ?? (snapshot?.agentCustomization as Record<string, unknown> | undefined);
		return legacy?.serviceChannelEnabled === true;
	} catch {
		return false;
	}
}

/** 常驻服务能力未启用的统一拒绝文案 */
const SERVICE_DISABLED_ERROR = '常驻服务能力未启用（设置 agent.serviceChannelEnabled）';

/** broker 连接失败的统一前缀（与「服务不存在」区分：故障必须原样外露给调用方） */
const BROKER_CONNECT_ERROR_PREFIX = '常驻服务 broker 连接失败';

/** 工作区根 → 守护进程服务注册表（懒创建；失败缓存清除允许下次重试） */
const serviceRegistries = new Map<string, Promise<ServiceRegistryService>>();

/**
 * 取（必要时创建）工作区对应的守护进程服务注册表。
 * 连接失败按错误向上抛（携带 broker 前缀）：调用方据此报「broker 故障」，
 * 不会降级成「服务不存在」这类误导结论；失败的 promise 不留在缓存中（下次重试）。
 * @param workspaceRoot 工作区根
 * @returns 注册表
 */
function getWorkspaceServiceRegistry(workspaceRoot: string): Promise<ServiceRegistryService> {
	const cached = serviceRegistries.get(workspaceRoot);
	if (cached) return cached;
	const promise = (async () => {
		try {
			const client = await createDaemonClient({
				userDataDir: readUserDataDir(),
				projectDir: workspaceRoot,
				brokerScriptPath: resolveBrokerScriptPath(),
			});
			return createServiceRegistryService({ client });
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			throw new Error(`${BROKER_CONNECT_ERROR_PREFIX}：${reason}`);
		}
	})();
	serviceRegistries.set(workspaceRoot, promise);
	void promise.then(
		() => undefined,
		// info 连接失败即清缓存：下次调用重新尝试建连（不留永久失败态）
		() => serviceRegistries.delete(workspaceRoot),
	);
	return promise;
}

/**
 * 判定按名查询的「服务不存在」错误。
 * 运行层把守护进程应答统一包成 `service status unavailable: …`，
 * 仅其内层为 `service <name> not found` 才算按名未找到；其余（连接中断、
 * 协议错误、超时等）视为 broker 故障，必须上抛而非伪装成未找到。
 * @param error 运行错误
 * @returns 仅按名未找到时 true
 */
function isServiceNotFound(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return (
		message.startsWith('service status unavailable:') &&
		/\bservice \S+ not found\b/.test(message)
	);
}

/** 守护进程快照 → proc:// 服务视图（附预渲染状态行） */
function toServiceView(snapshot: DaemonSnapshot): IdeProcServiceView {
	return {
		name: snapshot.name,
		state: snapshot.state,
		...(snapshot.pid !== undefined ? { pid: snapshot.pid } : {}),
		startedAt: snapshot.startedAt,
		...(snapshot.readyAt !== undefined ? { readyAt: snapshot.readyAt } : {}),
		...(snapshot.exitCode !== undefined ? { exitCode: snapshot.exitCode } : {}),
		persist: snapshot.persist,
		detached: snapshot.detached,
		statusText: formatServiceStatus(snapshot, Date.now()),
	};
}

/**
 * 构建常驻服务控制面（proc:// 服务分支；未提供工作区根时返回 undefined）。
 * 能力开关关闭时静默空清单/精确拒绝，不接触守护进程；
 * 开启后按工作区根懒创建并缓存守护进程客户端（短生命周期客户端会触发空闲退出）。
 * @param workspaceRoot 工作区根（缺省不接服务面）
 * @returns 常驻服务控制面或 undefined
 */
export function createServiceControl(workspaceRoot: string | undefined): ProcServiceControl | undefined {
	if (!workspaceRoot) return undefined;
	const requireRegistry = async (): Promise<ServiceRegistryService> => {
		if (!isServiceChannelEnabled()) {
			throw new Error(SERVICE_DISABLED_ERROR);
		}
		// info 连接失败按 broker 故障上抛（不降级成「服务不存在」类误导文案）
		return getWorkspaceServiceRegistry(workspaceRoot);
	};
	return {
		/** 容错列举：开关关闭返回空清单；broker/守护进程故障返回空清单 + error 行 */
		async list() {
			if (!isServiceChannelEnabled()) return { services: [] };
			try {
				const registry = await getWorkspaceServiceRegistry(workspaceRoot);
				const snapshots = await registry.operations.list();
				return { services: snapshots.map(toServiceView) };
			} catch (error) {
				return { services: [], error: error instanceof Error ? error.message : String(error) };
			}
		},
		/**
		 * 按名查询：能力未启用或服务确实不存在返回 undefined；
		 * broker 连接失败与守护进程故障按错误上抛，
		 * 调用方（read/stdin/mode）据此报「broker 故障」而非「未找到服务」。
		 */
		async find(name) {
			if (!isServiceChannelEnabled()) return undefined;
			const registry = await getWorkspaceServiceRegistry(workspaceRoot);
			try {
				const snapshot = await registry.operations.find(name);
				return snapshot ? toServiceView(snapshot) : undefined;
			} catch (error) {
				if (isServiceNotFound(error)) return undefined;
				throw error;
			}
		},
		/** 向服务 stdin 写入（无换行结尾补 \r；空内容即回车） */
		async send(name, data) {
			const registry = await requireRegistry();
			const payload = /[\r\n]$/.test(data) ? data : `${data}\r`;
			const snapshot = await registry.operations.send(name, payload);
			return toServiceView(snapshot);
		},
		/** 切换生命周期模式 */
		async mode(name, mode) {
			const registry = await requireRegistry();
			const snapshot = await registry.operations.mode(name, mode);
			return toServiceView(snapshot);
		},
		/** 停止服务 */
		async stop(name) {
			const registry = await requireRegistry();
			const snapshot = await registry.operations.stop(name);
			return toServiceView(snapshot);
		},
		/** 读取日志尾部 */
		async logs(name, lines) {
			const registry = await requireRegistry();
			return registry.operations.logs(name, lines === undefined ? {} : { lines });
		},
		/** 日志文件路径（同步计算，不接触守护进程；未启用返回 null） */
		logPath(name) {
			if (!isServiceChannelEnabled()) return null;
			return serviceLogLocation(resolveClientRuntimeDir(readUserDataDir(), workspaceRoot), name);
		},
	};
}

/** 管道字节解码（UTF-8 + 回车进度归一为换行 + 控制序列剥除） */
function decodeStreamText(data: Buffer): string {
	return stripAnsiControlSequences(new TextDecoder().decode(data).replace(/\r\n?/g, '\n'));
}

/** 异步任务条目 → proc:// 任务视图 */
function toJobView(job: IdeAsyncJob): IdeAsyncJobView {
	return {
		id: job.id,
		title: job.label,
		status: job.status,
		...(job.resultText !== undefined || job.errorText !== undefined
			? { summary: job.resultText ?? job.errorText }
			: {}),
		...(job.resultText !== undefined ? { resultText: job.resultText } : {}),
		...(job.errorText !== undefined ? { errorText: job.errorText } : {}),
		type: job.type,
		...(job.startTime !== undefined ? { startTime: job.startTime } : {}),
		...(job.endTime !== undefined ? { endTime: job.endTime } : {}),
		...(job.streams !== undefined ? { hasStreams: true } : {}),
	};
}

/** 子代理任务条目 → proc:// agent 视图（活动取 liveOutput 尾行） */
function toAgentView(task: SubAgentTask): IdeProcAgentView {
	const liveLines = (task.liveOutput ?? '')
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
	return {
		id: task.id,
		status: task.status,
		ageMs: Math.max(0, Date.now() - task.createdAt),
		...(liveLines.length > 0 ? { activity: liveLines[liveLines.length - 1].slice(0, 80) } : {}),
		...(task.keepAlive ? { keepAlive: true } : {}),
		...(typeof task.completionPercent === 'number' ? { completionPercent: task.completionPercent } : {}),
	};
}

/** 创建异步任务控制提供方选项 */
export interface AsyncJobControlProviderOptions {
	/** 子代理注册表（proc:// 的 job 外运行中 agent 枚举/终止数据源） */
	subAgentRegistry?: SubAgentRegistry;
	/** 常驻服务控制面（proc:// 服务分支；缺省未接线） */
	serviceControl?: ProcServiceControl;
}

/**
 * 异步任务控制提供方（绑定任务管理器）。
 * 归属隔离：ownerId=会话线程 id；缺省时 fail-closed 不可见任何任务/agent。
 * @param manager 任务管理器
 * @param options 数据源选项（子代理注册表 / 常驻服务控制面）
 * @returns proc:// 数据源
 */
export function createAsyncJobControlProvider(
	manager: IdeAsyncJobManagerCore,
	options?: AsyncJobControlProviderOptions,
): AsyncJobControlProvider {
	const registry = options?.subAgentRegistry;
	/** 归属校验：任务属于 ownerId（跨线程不可见不可控） */
	const ownedJob = (jobId: string, ownerId?: string): IdeAsyncJob | undefined => {
		if (!ownerId) return undefined;
		const job = manager.get(jobId);
		return job && job.threadId === ownerId ? job : undefined;
	};
	/** 归属线程的活跃子代理查找（registry.get 为跨线程，经 list 收敛） */
	const ownedAgent = (agentId: string, ownerId?: string): SubAgentTask | undefined => {
		if (!registry || !ownerId) return undefined;
		return registry.list(ownerId).find((task) => task.id === agentId && ACTIVE_SUBAGENT_STATUSES.has(task.status));
	};
	return {
		/** 归属线程任务视图列表 */
		listJobs(ownerId?: string): IdeAsyncJobView[] {
			if (!ownerId) return [];
			return manager.list(ownerId).map(toJobView);
		},
		/** 按 id 查归属线程任务视图 */
		getJob(jobId: string, ownerId?: string): IdeAsyncJobView | undefined {
			const job = ownedJob(jobId, ownerId);
			return job ? toJobView(job) : undefined;
		},
		/** 终止归属线程任务（跨线程/不存在返回 false） */
		killJob(jobId: string, ownerId?: string): boolean {
			if (!ownedJob(jobId, ownerId)) return false;
			return manager.cancel(jobId);
		},
		/** job 外运行中 agent 视图列表（yuna 子代理任务不进任务表，活跃态即「job 外」） */
		listAgents(ownerId?: string): IdeProcAgentView[] {
			if (!registry || !ownerId) return [];
			return registry
				.list(ownerId)
				.filter((task) => ACTIVE_SUBAGENT_STATUSES.has(task.status))
				.map(toAgentView);
		},
		/** 按 id 查运行中 agent 视图 */
		getAgent(agentId: string, ownerId?: string): IdeProcAgentView | undefined {
			const task = ownedAgent(agentId, ownerId);
			return task ? toAgentView(task) : undefined;
		},
		/**
		 * 终止运行中 agent：中止子代理自身轮次 + 落终态 + init 记录持久化 + 墓碑 +
		 * 挂起审批解锁（与 TaskStop/面板关闭的核心终止语义一致；面板通知由渲染通道负责）。
		 */
		killAgent(agentId: string, ownerId?: string): boolean {
			const task = ownedAgent(agentId, ownerId);
			if (!task || !registry || !ownerId) return false;
			const runtime = task.runtime as { controller?: AbortController } | undefined;
			runtime?.controller?.abort();
			const stopped = registry.finish(agentId, 'stopped', '已被 proc:// 终止');
			if (stopped) {
				const root = defaultSubagentTranscriptRoot();
				if (root) {
					void updateSubagentInit(
						root,
						{ threadId: ownerId, agentId },
						{ status: 'stopped' },
					).catch(() => undefined);
					try {
						const tombstone = getAgentTombstonePath(root, ownerId, agentId);
						if (tombstone) {
							mkdirSync(pathDirname(tombstone), { recursive: true });
							appendFileSync(
								tombstone,
								serializeTombstoneRecord({
									threadId: ownerId,
									agentId,
									stoppedAt: Date.now(),
									reason: '已被 proc:// 终止',
								}),
								'utf8',
							);
						}
					} catch {
						// info 墓碑写失败不阻塞终止（可发现性降级，状态以注册表为准）
					}
					resolveApprovalWaitersForAgent(agentId);
				}
			}
			return stopped;
		},
		/** 列举任务保留的管道流 */
		listStreams(jobId: string, ownerId?: string): IdeJobStreamView[] {
			const job = ownedJob(jobId, ownerId);
			if (!job?.streams) return [];
			return job.streams.list().map((stream) => ({
				index: stream.id,
				open: stream.open,
				totalBytes: stream.total,
				producer: stream.producer,
				consumer: stream.consumer,
			}));
		},
		/** 读取单条管道流文本（有界尾部；头部丢弃量透传给 handler 渲染提示） */
		readStream(jobId: string, index: number, ownerId?: string): { text: string; droppedBytes: number } | undefined {
			const job = ownedJob(jobId, ownerId);
			const chunk = job?.streams?.read(index);
			if (!chunk) return undefined;
			return { text: decodeStreamText(chunk.data), droppedBytes: chunk.start };
		},
		// info 常驻服务控制面透传（未接线时缺省，handler 对服务分支给未接线错误）
		...(options?.serviceControl ? { services: options.serviceControl } : {}),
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
	/** 当前分支 entry 读取器（history://current/full 数据源；chatRpc 侧按需注入，同步/异步均可） */
	getTranscriptEntries?(
		threadId: string,
	): Promise<readonly SessionEntry[] | undefined> | readonly SessionEntry[] | undefined;
}

/**
 * 历史记录提供方（绑定会话快照访问器）。
 * @param accessor 快照访问器
 * @returns history:// 数据源
 */
export function createHistoryRecordProvider(accessor: IdeHistorySnapshotAccessor): HistoryRecordProvider {
	return {
		// info 线程索引补注册表三列（status/kind/parent）：仅主会话记录补全，
		// info 无线程记录或旁注 agent（非 main 类别）保持线程原样
		listThreads: () =>
			accessor.listThreads().map((thread) => {
				const record = AgentRegistryCore.global()
					.list()
					.find((ref) => ref.id === thread.id && ref.kind === 'main');
				if (!record) return thread;
				return {
					...thread,
					...(record.status !== undefined ? { status: record.status } : {}),
					kind: record.kind,
					...(record.parentId !== undefined ? { parentId: record.parentId } : {}),
				};
			}),
		getMessages: (threadId) => accessor.getMessages(threadId),
		getCurrentThreadId: () => accessor.getCurrentThreadId(),
		...(accessor.getSessionFile ? { getSessionFile: (threadId: string) => accessor.getSessionFile?.(threadId) } : {}),
		...(accessor.getTranscriptEntries
			? { getTranscriptEntries: (threadId: string) => accessor.getTranscriptEntries?.(threadId) }
			: {}),
	};
}
