/**
 * proc:// 协议 handler：后台任务 / 运行中子代理 / 常驻服务的统一控制面。
 *
 * URL 形态：
 * - proc://：可见目标列表（任务 + job 外运行中 agent + 常驻服务）
 * - proc://<id>：单目标状态（任务给结果/错误，agent 给活动，服务附日志尾部）
 * - proc://<id>/streams、proc://<id>/streams/<n>：任务管道流列举 / 单流读取
 * - proc://<id>/kill：终止（写专用，content 可省略，cancels 语义）
 * - proc://<id>/mode：切换常驻服务生命周期（写专用）
 *
 * 数据源经 AsyncJobControlProvider 缝注入（任务=asyncJobManagerCore，
 * agent=subAgentRegistry，常驻服务=守护进程服务注册表）。
 * stdin 与 mode 仅常驻服务可用（真实守护进程通道）；进程内任务与子代理
 * 无 stdin 概念，写入时给出精准错误而非假装成功。
 */
import { existsSync } from 'node:fs';

import type {
	InternalResource,
	InternalUrl,
	InternalWriteResult,
	LocateOptions,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	UrlToolSession,
	UrlToolTier,
	WriteContext,
} from './ideUrlRouterTypes';
import type { ProcReadDetails } from './ideUrlRouterTypes';
import { PROC_PROMPT_DOC, PROC_REFERENCE_DOC } from './ideUrlPromptDocs';

/** 后台任务视图（provider 供给的最小形状） */
export interface IdeAsyncJobView {
	/** 任务 id */
	id: string;
	/** 展示标题（命令摘要） */
	title: string;
	/** 状态（running/completed/failed/cancelled） */
	status: string;
	/** 结果/错误文本（列表行摘要用） */
	summary?: string;
	/** 任务类型（bash；本实现的数据源不产出带进度后缀的任务类型） */
	type?: string;
	/** 开始时刻（up/in 时长渲染） */
	startTime?: number;
	/** 结算时刻（running 时缺省） */
	endTime?: number;
	/** 结果文本（单任务分支渲染） */
	resultText?: string;
	/** 错误文本（单任务分支 Error: 前缀渲染） */
	errorText?: string;
	/** 是否保留了管道流（/streams 可用性提示） */
	hasStreams?: boolean;
}

/** job 外运行中 agent 视图（子代理注册表活跃条目） */
export interface IdeProcAgentView {
	/** agent 任务 id */
	id: string;
	/** 状态（running/waiting_input） */
	status: string;
	/** 存活时长（毫秒；列表 up 时长渲染） */
	ageMs: number;
	/** 最近活动（liveOutput 尾行截断；缺省无活动文本） */
	activity?: string;
	/** 驻留标记（keep-alive worker：无进行中轮次） */
	keepAlive?: boolean;
	/** 运行期完成度自评（0–100；进度后缀渲染） */
	completionPercent?: number;
}

/** 常驻服务视图（守护进程快照的最小形状） */
export interface IdeProcServiceView {
	/** 服务名 */
	name: string;
	/** 运行状态（starting/running/ready/restarting/stopping/exited/failed） */
	state: string;
	/** 进程标识 */
	pid?: number;
	/** 本代启动时刻 */
	startedAt: number;
	/** 就绪时刻 */
	readyAt?: number;
	/** 退出码 */
	exitCode?: number;
	/** 是否阻止守护进程空闲退出 */
	persist: boolean;
	/** 是否脱离守护进程独立运行 */
	detached: boolean;
	/** 预渲染状态行（列表行用） */
	statusText: string;
}

/** 单条管道流视图（/streams 行渲染） */
export interface IdeJobStreamView {
	/** 流序号（/streams/<n> 寻址键） */
	index: number;
	/** 是否仍开放（任务结算后关闭） */
	open: boolean;
	/** 累计字节数（含已丢弃头部） */
	totalBytes: number;
	/** 生产者描述 */
	producer: string;
	/** 消费者描述 */
	consumer: string;
}

/** 常驻服务生命周期模式 */
export type IdeProcServiceMode = 'session' | 'persist' | 'detached';

/** 常驻服务操作面（守护进程通道；未启用/未接线时 provider 不携带该字段） */
export interface ProcServiceControl {
	/**
	 * 容错列举：守护进程不可达时返回空清单 + error 文案（不抛出，
	 * 保证任务/agent 列表不被服务面故障拖垮）。
	 */
	list(): Promise<{ services: IdeProcServiceView[]; error?: string }>;
	/** 按名查询；不存在返回 undefined */
	find(name: string): Promise<IdeProcServiceView | undefined>;
	/** 向服务 stdin 写入（空 content 语义为回车） */
	send(name: string, data: string): Promise<IdeProcServiceView>;
	/** 切换生命周期模式 */
	mode(name: string, mode: IdeProcServiceMode): Promise<IdeProcServiceView>;
	/** 停止服务 */
	stop(name: string): Promise<IdeProcServiceView>;
	/** 读取日志尾部 */
	logs(name: string, lines?: number): Promise<string>;
	/** 日志文件路径（locate 数据源；不可用返回 null） */
	logPath(name: string): string | null;
}

/** 异步任务控制提供方缝 */
export interface AsyncJobControlProvider {
	/** 归属线程任务视图（ownerId 缺省时 fail-closed 返回空） */
	listJobs(ownerId?: string): IdeAsyncJobView[];
	/** 按 id 查归属线程任务；跨线程/不存在返回 undefined */
	getJob(jobId: string, ownerId?: string): IdeAsyncJobView | undefined;
	/** 终止归属线程任务；跨线程/不存在/已终态返回 false */
	killJob(jobId: string, ownerId?: string): boolean | Promise<boolean>;
	/** job 外运行中 agent 视图（ownerId 线程隔离） */
	listAgents?(ownerId?: string): IdeProcAgentView[];
	/** 按 id 查运行中 agent；跨线程/不存在返回 undefined */
	getAgent?(agentId: string, ownerId?: string): IdeProcAgentView | undefined;
	/** 终止运行中 agent（中止轮次 + 落终态 + 持久化状态补写）；跨线程/不存在返回 false */
	killAgent?(agentId: string, ownerId?: string): boolean | Promise<boolean>;
	/** 列举任务保留的管道流；未挂载记录器返回 undefined */
	listStreams?(jobId: string, ownerId?: string): IdeJobStreamView[];
	/** 读取单条管道流文本；未命中返回 undefined */
	readStream?(jobId: string, index: number, ownerId?: string): { text: string; droppedBytes: number } | undefined;
	/** 常驻服务操作面（未启用/未接线时缺省） */
	services?: ProcServiceControl;
}

/** 进程级提供方（装配侧注入） */
let jobProvider: AsyncJobControlProvider | undefined;

/**
 * 注入异步任务控制提供方。
 * @param provider 提供方实现
 */
export function setAsyncJobControlProvider(provider: AsyncJobControlProvider | undefined): void {
	jobProvider = provider;
}

/** proc:// 路径动作 */
type ProcAction = 'stdin' | 'mode' | 'kill' | 'streams';

/** proc:// 目标（id + 动作；streams 可带流序号） */
interface ProcTarget {
	/** 目标 id（裸 URL 为空串） */
	id: string;
	/** 动作 */
	action: ProcAction;
	/** streams 动作的流序号（缺省为列举） */
	stream?: number;
}

/** /streams 路径正则（/streams 或 /streams/<n>） */
const STREAMS_PATH = /^\/streams(?:\/(\d+))?\/?$/;

/**
 * 解析 proc:// 目标并做形态校验（拒绝 search/hash 与未知路径）。
 * @param url 已解析 URL
 * @returns 目标（id + 动作 + 可选流序号）
 */
function parseProcTarget(url: InternalUrl): ProcTarget {
	const path = url.rawPathname ?? url.pathname;
	const streams = STREAMS_PATH.exec(path);
	if (
		url.search ||
		url.hash ||
		(!streams && path !== '' && path !== '/' && path !== '/mode' && path !== '/kill')
	) {
		throw new Error(
			`无效的 proc:// URL：${url.rawHref ?? url.href}。可用形态：proc://、proc://<id>、proc://<id>/streams[/<n>]、proc://<id>/kill、proc://<id>/mode。`,
		);
	}
	// info 任务 id 不透明：当前 bg_<n> 与未来两词 slug 均原样透传，仅拒绝路径穿越
	const id = url.rawHost || url.hostname;
	if (!id && streams) {
		throw new Error('proc://<id>/streams 需要任务 id，例如 proc://job_3/streams');
	}
	if (id.includes('/') || id === '.' || id === '..') {
		throw new Error(`无效的任务 id：${id}`);
	}
	if (streams) {
		return {
			id,
			action: 'streams',
			stream: streams[1] === undefined ? undefined : Number(streams[1]),
		};
	}
	return { id, action: path === '/mode' ? 'mode' : path === '/kill' ? 'kill' : 'stdin' };
}

/**
 * 写专用动作的读保护错误：读取不产生副作用，并给出正确写法引导。
 * @param id 目标 id
 * @param action 动作（kill/mode）
 * @returns 错误文案
 */
function writeOnlyError(id: string, action: 'kill' | 'mode'): string {
	if (action === 'kill') {
		return `proc://${id}/kill 只可写入；读取不会终止任何目标。要终止 ${id}，请调用 write（path 为 proc://${id}/kill，无需 content）；状态请读 proc://${id}。`;
	}
	return `proc://${id}/mode 只可写入；模式与 stdin 仅常驻服务可用。要切换服务模式，请调用 write（path 为 proc://${id}/mode，content 为 persist、session 或 detached）；当前状态请读 proc://${id}。`;
}

/**
 * 时长格式化（45s / 3m20s / 2h5m / 3d2h）。
 * @param ms 毫秒数
 * @returns 格式化文本
 */
function formatIdeDuration(ms: number): string {
	const totalSec = Math.max(0, Math.floor(ms / 1000));
	if (totalSec < 60) {
		return `${totalSec}s`;
	}
	const minutes = Math.floor(totalSec / 60);
	const seconds = totalSec % 60;
	if (minutes < 60) {
		return seconds > 0 ? `${minutes}m${seconds}s` : `${minutes}m`;
	}
	const hours = Math.floor(minutes / 60);
	const restMinutes = minutes % 60;
	if (hours < 24) {
		return restMinutes > 0 ? `${hours}h${restMinutes}m` : `${hours}h`;
	}
	const days = Math.floor(hours / 24);
	return `${days}d${hours % 24}h`;
}

/**
 * 任务行时长段：运行中给 up，已结算给 in（缺开始时刻时省略）。
 * @param view 任务视图
 * @param now 当前时刻
 * @returns 时长文本（可为空串）
 */
function jobDurationText(view: IdeAsyncJobView, now: number): string {
	if (view.startTime === undefined) {
		return '';
	}
	const endMs = view.endTime ?? now;
	return ` ${view.endTime === undefined ? 'up' : 'in'} ${formatIdeDuration(Math.max(0, endMs - view.startTime))}`;
}

/**
 * agent 行活动后缀：等待输入 / 驻留空闲说明 + 完成度进度。
 * @param agent agent 视图
 * @returns 活动后缀文本
 */
function agentActivitySuffix(agent: IdeProcAgentView): string {
	const parts: string[] = [];
	if (agent.activity) {
		parts.push(` — ${agent.activity}`);
	}
	if (agent.status === 'waiting_input') {
		parts.push(' — 等待用户输入');
	} else if (agent.keepAlive) {
		parts.push(' — 驻留等待下一批输入（无进行中轮次）');
	}
	if (agent.completionPercent !== undefined && agent.status === 'running') {
		parts.push(` ~${agent.completionPercent}%`);
	}
	return parts.join('');
}

/** proc:// 列表读细节（details.proc 槽位的结构化承载：jobs/agents/daemons） */
export interface ProcListingReadDetails extends ProcReadDetails {
	/** 可见任务快照 */
	jobs: IdeAsyncJobView[];
	/** job 外运行中 agent 快照 */
	agents: IdeProcAgentView[];
	/** 常驻服务快照 */
	daemons: IdeProcServiceView[];
}

/**
 * 要求调用上下文携带工具会话（fail-closed：归属隔离与服务面均依赖会话身份）。
 * @param context 调用上下文
 * @returns 工具会话
 */
function requireProcSession(context: ResolveContext | WriteContext | undefined) {
	const session = context?.session;
	if (!session) {
		throw new Error('proc:// 需要工具会话上下文（session）。');
	}
	return session;
}

/** 单服务日志读取行数上限（与服务控制面日志读取一致） */
const SERVICE_LOG_LINES = 200;

/**
 * proc:// 协议 handler。
 * kill 免 content 且按 cancels 语义过 plan 门（审批仍走 tier）。
 */
export class IdeProcUrlHandler implements ProtocolHandler {
	readonly scheme = 'proc';
	readonly spec: SchemeSpec = {
		backing: 'device',
		selectors: 'lines',
		immutable: true,
		write: {
			via: 'handler',
			payload: 'verbatim',
			// info 任务/服务控制属工作区变更（终止与写入均影响外部进程）
			scope: 'workspace',
			tier: () => 'exec',
			// info kill 免 content（cancels 语义：过 plan 门等同 coordination）
			contentOptional: (url) => (url.rawPathname ?? '').replace(/^\//, '') === 'kill',
			cancels: (url) => (url.rawPathname ?? '').replace(/^\//, '') === 'kill',
		},
	};

	/** 文档面：恒广告（后台任务面恒存在） */
	promptDoc(): string | undefined {
		return PROC_PROMPT_DOC;
	}

	/** 长尾语法：/streams、stdin 与 mode（按需文档 help://read/urls） */
	promptReference(): string | undefined {
		return PROC_REFERENCE_DOC;
	}

	/**
	 * 解析资源：列表 / 单目标三分支 / 管道流读取。
	 * 写专用动作（kill/mode）的读取被拒绝并给写法引导。
	 * @param url 已解析 URL
	 * @param context 调用上下文（session 必需）
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const provider = requireProvider();
		const session = requireProcSession(context);
		// info 归属隔离：ownerId=会话线程 id；缺省时 fail-closed 不可见任何任务/agent
		const ownerId = session.threadId;
		const target = parseProcTarget(url);
		if (target.action === 'streams') {
			return this.streamsResource(url, provider, target, ownerId);
		}
		if (target.action !== 'stdin') {
			throw new Error(writeOnlyError(target.id || '<id>', target.action));
		}
		const jobs = provider.listJobs(ownerId);
		const agents = provider.listAgents?.(ownerId) ?? [];
		const servicesRes = provider.services ? await provider.services.list() : { services: [] };
		// info 裸 proc://：任务 + job 外 agent + 常驻服务 + broker 错误行
		if (!target.id) {
			const now = Date.now();
			const rows = [
				...jobs.map(
					(job) =>
						`proc://${job.id} [${job.type ?? 'bash'}] ${job.status}${jobDurationText(job, now)} — ${job.title.replace(/\s+/g, ' ')}`,
				),
				...agents.map(
					(agent) =>
						`proc://${agent.id} [task] running up ${formatIdeDuration(agent.ageMs)}${agentActivitySuffix(agent)}`,
				),
				...servicesRes.services.map((service) => service.statusText),
				...(servicesRes.error ? [`常驻服务不可用（守护进程）：${servicesRes.error}`] : []),
			];
			const content = rows.join('\n') || '（无后台任务、agent 或服务）';
			// info 结构化清单经 details.proc 承载（jobs/agents/daemons 字段；渲染层按需消费）
			const procDetails: ProcListingReadDetails = {
				summary: `${jobs.length} 任务 · ${agents.length} agent · ${servicesRes.services.length} 服务`,
				jobs,
				agents,
				daemons: servicesRes.services,
			};
			return {
				url: url.href,
				content,
				contentType: 'text/plain',
				size: Buffer.byteLength(content),
				isDirectory: true,
				details: { proc: procDetails },
			};
		}
		const id = target.id;
		const service = servicesRes.services.find((item) => item.name === id);
		const job = provider.getJob(id, ownerId);
		const agent = !job ? provider.getAgent?.(id, ownerId) : undefined;
		if (job && service) {
			throw new Error(`proc://${id} 歧义：任务 ${id} 与常驻服务 ${id} 同名并存。`);
		}
		if (agent && service) {
			throw new Error(`proc://${id} 歧义：agent ${id} 与常驻服务 ${id} 同名并存。`);
		}
		if (service) {
			return this.serviceResource(url, provider, id);
		}
		if (job) {
			return this.jobResource(url, job);
		}
		if (agent) {
			return this.agentResource(url, agent);
		}
		if (servicesRes.error) {
			throw new Error(`未找到后台任务、agent 或服务：${id}（常驻服务不可用：${servicesRes.error}）`);
		}
		throw new Error(`未找到后台任务、agent 或服务：${id}。可用目标见 proc:// 列表。`);
	}

	/**
	 * 单任务状态：头部行 + 结果文本 + 错误文本 + 运行中管道流提示。
	 * @param url 已解析 URL
	 * @param job 任务视图
	 * @returns 资源
	 */
	private jobResource(url: InternalUrl, job: IdeAsyncJobView): InternalResource {
		const header = `proc://${job.id} [${job.type ?? 'bash'}] — ${job.status} — ${job.title}`;
		const lines = [header];
		if (job.resultText) {
			lines.push(job.resultText);
		}
		if (job.errorText) {
			lines.push(`Error: ${job.errorText}`);
		}
		// info 运行中任务的实时输出在 spawn 闭包内（不落任务行）；挂载了管道流记录器时给出读取指引
		if (job.status === 'running' && job.hasStreams) {
			lines.push(`管道流：proc://${job.id}/streams（读取已保留的输出字节）`);
		}
		const content = lines.join('\n');
		return {
			url: url.href,
			content,
			contentType: 'text/plain',
			size: Buffer.byteLength(content),
			details: { proc: { jobId: job.id, summary: header } },
		};
	}

	/**
	 * 单 agent 状态：活动说明 + agent:// 转录指针。
	 * @param url 已解析 URL
	 * @param agent agent 视图
	 * @returns 资源
	 */
	private agentResource(url: InternalUrl, agent: IdeProcAgentView): InternalResource {
		const header = `proc://${agent.id} [task] — running — ${agent.activity ?? 'agent'}${agentActivitySuffix(agent)}`;
		// info yuna 子代理转录句柄为 agent://<id>（history:// 为会话历史，不指向子代理）
		const content = `${header}\nagent://${agent.id}`;
		return {
			url: url.href,
			content,
			contentType: 'text/plain',
			size: Buffer.byteLength(content),
			details: { proc: { jobId: agent.id, summary: header } },
		};
	}

	/**
	 * 单服务状态：状态头 + ready/persist/detached/exit 标记 + 日志尾部 + 日志文件定位。
	 * @param url 已解析 URL
	 * @param provider 提供方
	 * @param id 服务名
	 * @returns 资源
	 */
	private async serviceResource(
		url: InternalUrl,
		provider: AsyncJobControlProvider,
		id: string,
	): Promise<InternalResource> {
		const services = provider.services;
		if (!services) {
			throw new Error(`未找到常驻服务：${id}（常驻服务能力未启用或未接线）。`);
		}
		const service = await services.find(id);
		if (!service) {
			throw new Error(`未找到常驻服务：${id}。可用服务见 proc:// 列表。`);
		}
		const ready =
			service.readyAt !== undefined || service.state === 'ready' || service.state === 'running';
		const header = `${service.statusText}\nready=${ready} persist=${service.persist} detached=${service.detached}${service.exitCode === undefined ? '' : ` exit=${service.exitCode}`}`;
		let logs = '';
		try {
			logs = await services.logs(id, SERVICE_LOG_LINES);
		} catch (error) {
			logs = `（日志读取失败：${error instanceof Error ? error.message : String(error)}）`;
		}
		const content = logs ? `${header}\n${logs}` : header;
		const logPath = services.logPath(id);
		return {
			url: url.href,
			content,
			contentType: 'text/plain',
			size: Buffer.byteLength(content),
			...(logPath && existsSync(logPath) ? { sourcePath: logPath } : {}),
			details: { proc: { jobId: id, summary: header } },
		};
	}

	/**
	 * 管道流读取：/streams 列举，/streams/<n> 读单流字节（头部丢弃给提示）。
	 * @param url 已解析 URL
	 * @param provider 提供方
	 * @param target 目标（含可选流序号）
	 * @param ownerId 归属线程 id
	 * @returns 资源
	 */
	private streamsResource(
		url: InternalUrl,
		provider: AsyncJobControlProvider,
		target: ProcTarget,
		ownerId?: string,
	): InternalResource {
		const job = provider.getJob(target.id, ownerId);
		if (!job) {
			throw new Error(`未找到后台任务：${target.id}（仅任务有管道流）。`);
		}
		const streams = provider.listStreams?.(target.id, ownerId) ?? [];
		if (streams.length === 0) {
			throw new Error(`proc://${target.id} 没有管道流记录（仅挂载了流记录器的后台任务可读）。`);
		}
		if (target.stream === undefined) {
			const content =
				streams
					.map(
						(stream) =>
							`proc://${target.id}/streams/${stream.index} ${stream.open ? 'open' : 'closed'} — ${stream.producer} → ${stream.consumer}（${stream.totalBytes} 字节）`,
					)
					.join('\n') || '（无管道流）';
			return {
				url: url.href,
				content,
				contentType: 'text/plain',
				size: Buffer.byteLength(content),
				isDirectory: true,
			};
		}
		const chunk = provider.readStream?.(target.id, target.stream, ownerId);
		if (!chunk) {
			throw new Error(
				`流不存在：proc://${target.id}/streams/${target.stream}。可用流见 proc://${target.id}/streams。`,
			);
		}
		// info 有界尾部保留：头部丢弃量如实提示（读到的是保留窗口内的尾部字节）
		const content =
			chunk.droppedBytes > 0 ? `[前 ${chunk.droppedBytes} 字节已丢弃]\n${chunk.text}` : chunk.text;
		return {
			url: url.href,
			content,
			contentType: 'text/plain',
			size: Buffer.byteLength(content),
		};
	}

	/**
	 * 定位常驻服务日志文件；任务/agent/裸 URL/写专用动作返回 null。
	 * @param url 已解析 URL
	 * @param context 调用上下文（session 必需）
	 * @param options locate 选项（create 时缺失也返回路径）
	 * @returns 日志路径或 null
	 */
	async locate(
		url: InternalUrl,
		context?: ResolveContext,
		options?: LocateOptions,
	): Promise<string | null> {
		const provider = requireProvider();
		const session = requireProcSession(context);
		const ownerId = session.threadId;
		const target = parseProcTarget(url);
		if (!target.id || target.action !== 'stdin') {
			return null;
		}
		// info 任务与 agent 无日志文件（仅常驻服务有守护进程落盘日志）
		if (provider.getJob(target.id, ownerId) || provider.getAgent?.(target.id, ownerId)) {
			return null;
		}
		const logPath = provider.services?.logPath(target.id) ?? null;
		if (!logPath) {
			return null;
		}
		return options?.create || existsSync(logPath) ? logPath : null;
	}

	/**
	 * 写路径：kill（任务/agent/服务）/ stdin（仅服务）/ mode（仅服务）。
	 * @param url 已解析 URL
	 * @param content 写入内容（stdin 输入 / mode 名；kill 可省略）
	 * @param context 写上下文（session 必需）
	 * @returns 写结果（details.proc 供渲染卡片）
	 */
	async write(
		url: InternalUrl,
		content: string,
		context?: WriteContext,
	): Promise<InternalWriteResult> {
		const provider = requireProvider();
		const session = requireProcSession(context);
		const ownerId = session.threadId;
		const target = parseProcTarget(url);
		if (target.action === 'streams') {
			throw new Error(`proc://${target.id}/streams 只可读取。`);
		}
		if (!target.id) {
			throw new Error(
				'写入需要目标：proc://<service>（stdin 输入）、proc://<id>/kill（终止）或 proc://<service>/mode（切换模式）；stdin 与 mode 仅常驻服务可用。',
			);
		}
		const id = target.id;
		const job = provider.getJob(id, ownerId);
		const agent = provider.getAgent?.(id, ownerId);
		// info 服务查询：终止进程内目标时容忍 broker 故障（服务查不到只丢失同名碰撞检测）
		let service: IdeProcServiceView | undefined;
		if (provider.services) {
			try {
				service = await provider.services.find(id);
			} catch (error) {
				if (target.action !== 'kill' || !(job || agent)) {
					throw error;
				}
			}
		}
		if ((job || agent) && service) {
			throw new Error(`proc://${id} 歧义：${job ? '任务' : 'agent'} ${id} 与常驻服务 ${id} 同名并存。`);
		}
		if ((job || agent) && !service && target.action !== 'kill') {
			const kind = job ? '任务' : 'agent';
			throw new Error(
				`${id} 是进程内${kind}；stdin 与 persist/session/detached 模式仅常驻服务可用。需要 stdin 或生命周期控制的长活工作请以命名常驻服务启动。要终止，调用 write（path 为 proc://${id}/kill，无需 content）。`,
			);
		}
		const services = provider.services;
		if (target.action === 'mode') {
			if (!services || !service) {
				throw new Error(`未找到常驻服务：${id}。mode 仅常驻服务可用。`);
			}
			if (content !== 'persist' && content !== 'session' && content !== 'detached') {
				throw new Error('服务模式必须是 persist、session 或 detached。');
			}
			const updated = await services.mode(id, content);
			const text = `已切换 ${updated.statusText}；mode=${content}`;
			return {
				content: [{ type: 'text', text }],
				details: { proc: { jobId: id, action: 'mode', summary: text } },
			};
		}
		if (target.action === 'stdin') {
			if (!services || !service) {
				throw new Error(
					`未找到常驻服务：${id}。stdin 仅常驻服务可用（进程内任务与 agent 无输入通道；空 content 语义为回车）。`,
				);
			}
			const updated = await services.send(id, content);
			const text = `已写入 ${updated.statusText} 的 stdin（${content.length} 字符）。`;
			return {
				content: [{ type: 'text', text }],
				details: { proc: { jobId: id, action: 'stdin', summary: text } },
			};
		}
		// info kill：服务 → 守护进程停止；任务/agent → 归属校验后终止
		if (services && service) {
			const updated = await services.stop(id);
			const text = `已停止 ${updated.statusText}。`;
			return {
				content: [{ type: 'text', text }],
				details: { proc: { jobId: id, action: 'kill', summary: text } },
			};
		}
		if (job) {
			const ok = await provider.killJob(id, ownerId);
			const text = ok
				? `已终止任务 ${id}（${job.title}）。`
				: `${id} 终止失败（可能已终态或不属于当前会话）。`;
			return {
				content: [{ type: 'text', text }],
				details: { proc: { jobId: id, action: 'kill', summary: text } },
			};
		}
		if (agent) {
			const ok = await provider.killAgent?.(id, ownerId);
			const text = ok
				? `已终止 agent ${id}（中止轮次并落终态）。`
				: `${id} 终止失败（可能已终态或不属于当前会话）。`;
			return {
				content: [{ type: 'text', text }],
				details: { proc: { jobId: id, action: 'kill', summary: text } },
			};
		}
		throw new Error(`未找到后台任务、agent 或服务：${id}。可用目标见 proc:// 列表。`);
	}

	/**
	 * 写门 tier（spec.write.tier 的显式引用形态，供测试与策略查询）。
	 * @param _url 已解析 URL
	 * @param _content 写入内容
	 * @param _session 工具会话
	 * @returns exec 档（任务控制是特权操作）
	 */
	tierOf(_url: InternalUrl, _content: string | undefined, _session: UrlToolSession | undefined): UrlToolTier {
		return 'exec';
	}
}

/**
 * 要求任务控制提供方已注入（装配侧接线前置条件）。
 * @returns 提供方
 */
function requireProvider(): AsyncJobControlProvider {
	if (!jobProvider) {
		throw new Error('proc:// 异步任务提供方未注入（装配侧未接线）。');
	}
	return jobProvider;
}
