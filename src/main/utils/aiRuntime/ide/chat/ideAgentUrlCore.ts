/**
 * agent:// 协议 handler：子代理输出读取 + 运行中进度视图 + 消息投递。
 *
 * URL 形态：
 * - agent://：子代理任务索引
 * - agent://<taskId>：任务输出 markdown（运行中给进度视图兜底）
 * - agent://<taskId>/<jsonPath>：终态结果 JSON 字段提取（value 形态；
 *   `/` 分段优先（agent://P.C/reports/0/data），段内点号按点拆分以兼容既有点分形态
 * - write agent://<taskId>：向对等子代理投递消息；write agent://all：广播（仅主代理可发起）
 * - ?progress：单目标进度更新标记（广播不接受）
 *
 * 数据源经 SubAgentRecordProvider 缝注入（对接 subAgentCore 注册表）。
 * 跨会话枚举：内存 subAgentRegistry 为主源；磁盘产物（`<id>.md` + 同目录
 * `<id>.json` sidecar）为兜底源，内存无该 agent 时按磁盘产物读取。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type {
	InternalResource,
	InternalUrl,
	InternalWriteResult,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	WriteContext,
} from './ideUrlRouterTypes';
import { AGENT_PROMPT_DOC } from './ideUrlPromptDocs';
import { sessionFilesFromDisk } from '../registry/registryHelpersCore';
import { resolveThreadArtifactsDir } from '../registry/sessionAnchorCore';
// info IRC 投递回执类型（写投递结果四态）
import type { IrcDeliveryReceipt } from '../irc/ircBusCore';
// info 跨实例任务消息：远端地址判定、归属标签与名单呈现
import {
	formatInstanceOwner,
	renderCrossInstancePeerSummary,
	renderCrossInstanceRoster,
	resolveCrossInstanceUrl,
	type CrossInstancePeerView,
} from '../irc/crossInstanceCore';
import type { PeerAddress } from '../irc/meshProtocolCore';
import type { SidecarSnapshot } from '../irc/sidecarCore';

/** 跨实例任务消息文档面（task.crossInstance 开启时追加） */
const CROSS_INSTANCE_PROMPT_DOC = [
	'agent://peers — 列出本项目其他实例（按 pid）。',
	'agent://<pid> — 读取该实例主代理状态；agent://<pid>/<id> — 读取该实例子代理最新输出。',
	'write agent://<pid> — 向该实例主代理投递消息；write agent://<pid>/<id> — 直达其子代理。',
].join('\n');

/** 未知任务错误的模糊建议上限（候选 id 最多列 5 个） */
const MAX_ID_SUGGESTIONS = 5;

/** 子代理任务条目（provider 供给的最小形状） */
export interface IdeAgentTaskView {
	/** 任务 id */
	id: string;
	/** 展示标题 */
	title: string;
	/** 状态（running/waiting_input/completed/failed/stopped 等） */
	status: string;
	/** 终态结果文本（终态才有） */
	result?: string;
	/** 运行中实时输出（进度视图兜底源） */
	liveOutput?: string;
	/** 被新轮取代标记（已发布产物早于当前运行轮，读路径给取代横幅） */
	superseded?: boolean;
	/** 只读会话标记（只读聚焦会话任务为 true） */
	readOnly?: boolean;
	/** 对话骨架转录（进度视图的分节与最新文本数据源） */
	transcript?: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>;
}

/** 子代理记录提供方缝（subAgentCore 适配器实现） */
export interface SubAgentRecordProvider {
	/** 全部任务视图（呈现顺序由提供方负责） */
	listTasks(): IdeAgentTaskView[];
	/** 按 id 查任务；不存在返回 undefined */
	getTask(taskId: string): IdeAgentTaskView | undefined;
}

/** 写投递可选项（?progress 进度更新标记 / agent://all 广播） */
export interface IrcSendOptions {
	/** 进度更新（提示收件方随后还有正式回复） */
	progress?: boolean;
	/** 广播腿（不结束直接等待，也不结清直接提问） */
	broadcast?: boolean;
}

/** IRC 发送提供方缝（装配侧接线；解耦总线/注册表/鉴权链） */
export interface IrcSendProvider {
	/** 解析当前调用会话的发送者 agent id */
	resolveSenderId(context?: ResolveContext | WriteContext): string;
	/** 鉴权链校验（registry + 启用开关 + taskDepth 门禁） */
	canSend(senderId: string, context?: ResolveContext | WriteContext): { ok: boolean; error?: string };
	/** 广播授权校验（仅主代理可向 agent://all 广播，其余发送者拒绝） */
	canBroadcast(senderId: string): { ok: boolean; error?: string };
	/** 单目标投递（返回四态回执） */
	send(from: string, to: string, body: string, options?: IrcSendOptions): Promise<IrcDeliveryReceipt>;
	/** 广播目标列表（agent://all） */
	broadcastTargets(senderId: string): string[];
}

/** 进程级提供方（装配侧注入） */
let subAgentProvider: SubAgentRecordProvider | undefined;

/** 进程级跨实例任务消息提供方（装配侧注入；缺省关闭并回退本实例） */
let crossInstanceProvider: CrossInstanceProvider | undefined;

/**
 * 跨实例任务消息提供方缝（mesh 名单 + 归属 pid + 远端产物读取）。
 * 未注入或 isEnabled 为 false 时，数字形态目标按本地任务 id 处理。
 */
export interface CrossInstanceProvider {
	/** 是否启用跨实例任务消息（task.crossInstance 默认 true） */
	isEnabled(): boolean;
	/** 本实例 pid（归属标注） */
	localPid(): number;
	/** 本项目内其他实例名单 */
	listPeers(): CrossInstancePeerView[];
	/** 按 pid 取实例；不可达返回 undefined */
	getPeer(pid: number): CrossInstancePeerView | undefined;
	/** 读取远端实例已发布子代理产物 */
	readPeerOutput(pid: number, agentId: string): Promise<SidecarSnapshot | undefined>;
}

/** 进程级 IRC 发送提供方（装配侧注入） */
let ircProvider: IrcSendProvider | undefined;

/**
 * 注入子代理记录提供方。
 * @param provider 提供方实现
 */
export function setSubAgentRecordProvider(provider: SubAgentRecordProvider | undefined): void {
	subAgentProvider = provider;
}

/**
 * 注入 IRC 发送提供方。
 * @param provider 提供方实现
 */
export function setIrcSendProvider(provider: IrcSendProvider | undefined): void {
	ircProvider = provider;
}

/**
 * 注入跨实例任务消息提供方（undefined 关闭跨实例并回退本实例）。
 * @param provider 提供方实现
 */
export function setCrossInstanceProvider(provider: CrossInstanceProvider | undefined): void {
	crossInstanceProvider = provider;
}

/**
 * 从任务结果文本解析 JSON（agent://<id>/<jsonPath> 用）。
 * 结果非 JSON 时返回 undefined。
 * @param result 结果文本
 * @returns 解析对象；非 JSON undefined
 */
function parseResultJson(result: string): Record<string, unknown> | undefined {
	try {
		const parsed = JSON.parse(result) as unknown;
		if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
	} catch {
		// info 非 JSON 结果
	}
	return undefined;
}

/**
 * 安全 JSON 文本（提取值非字符串时的呈现；循环引用回退 null 字面量）。
 * @param value 提取值
 * @returns 两缩进 JSON 文本
 */
function safeJsonText(value: unknown): string {
	try {
		return JSON.stringify(value, null, 2) ?? 'null';
	} catch {
		return String(value);
	}
}

/**
 * 按段走查 JSON 值：对象段先按整段键匹配（键名含点也命中），
 * 未命中且段内含点时再按点逐段走查（既有 `.` 分段形态）；数组段按数字索引取值。
 * @param source 源值
 * @param segments 已解码的 `/` 分段
 * @returns 提取值；路径未命中返回 undefined
 */
function extractJsonValue(source: unknown, segments: readonly string[]): unknown {
	let current: unknown = source;
	for (const segment of segments) {
		if (current === null || current === undefined) {
			return undefined;
		}
		if (Array.isArray(current)) {
			const index = Number(segment);
			if (!Number.isInteger(index)) {
				return undefined;
			}
			current = current[index];
			continue;
		}
		if (typeof current !== 'object') {
			return undefined;
		}
		const record = current as Record<string, unknown>;
		if (Object.prototype.hasOwnProperty.call(record, segment)) {
			current = record[segment];
			continue;
		}
		// info 整段键未命中且段内含点：按点逐段走查（既有点分 URL 形态）
		if (segment.includes('.')) {
			let cursor: unknown = record;
			for (const part of segment.split('.')) {
				if (cursor === null || cursor === undefined) {
					return undefined;
				}
				if (Array.isArray(cursor)) {
					const index = Number(part);
					if (!Number.isInteger(index)) {
						return undefined;
					}
					cursor = cursor[index];
					continue;
				}
				if (typeof cursor !== 'object') {
					return undefined;
				}
				cursor = (cursor as Record<string, unknown>)[part];
			}
			current = cursor;
			continue;
		}
		return undefined;
	}
	return current;
}

/**
 * 判定 URL 是否带 JSON 提取段（pathname 非空且非单斜杠）。
 * @param url 已解析 URL
 * @returns 带提取段时 true
 */
function hasPathExtraction(url: InternalUrl): boolean {
	const pathname = url.rawPathname ?? url.pathname ?? '';
	return pathname !== '' && pathname !== '/';
}

/**
 * 解析 JSON 提取段：`/` 分段解码，段内点号保留（由 extractJsonValue 决定点拆）。
 * @param url 已解析 URL
 * @returns 解码后的段列表（无提取段返回空数组）
 */
function parseJsonPathSegments(url: InternalUrl): string[] {
	const rawPathname = (url.rawPathname ?? url.pathname ?? '').replace(/^\//, '');
	if (!rawPathname) {
		return [];
	}
	return rawPathname.split('/').map((segment) => {
		try {
			return decodeURIComponent(segment);
		} catch {
			// info 百分号编码非法：按原样分段
			return segment;
		}
	});
}

/**
 * 计算候选 id 与查询的模糊相似分（子序列匹配；连续与前缀命中加分）。
 * @param query 查询 id
 * @param candidate 候选 id
 * @returns 分数（0 表示无匹配）
 */
function fuzzyScore(query: string, candidate: string): number {
	const lowerQuery = query.toLowerCase();
	const lowerCandidate = candidate.toLowerCase();
	if (lowerQuery === lowerCandidate) {
		return Number.MAX_SAFE_INTEGER;
	}
	let score = lowerCandidate.includes(lowerQuery) ? 20 : 0;
	let cursor = 0;
	let streak = 0;
	for (const char of lowerQuery) {
		const hit = lowerCandidate.indexOf(char, cursor);
		if (hit < 0) {
			return 0;
		}
		streak = hit === cursor ? streak + 1 : 0;
		score += 1 + streak * 2 + (hit === 0 ? 4 : 0);
		cursor = hit + 1;
	}
	return score;
}

/**
 * 构造未知任务错误：列最接近候选 id，始终给 agent:// 与 history:// 双索引导航。
 * @param outputId 未知 id
 * @param candidates 候选 id 池
 * @returns 错误
 */
function notFoundError(outputId: string, candidates: Iterable<string>): Error {
	const unique = [...new Set(candidates)].filter((id) => id !== outputId);
	const suggestions = unique
		.map((id) => ({ id, score: fuzzyScore(outputId, id) }))
		.filter((item) => item.score > 0)
		.sort((left, right) => right.score - left.score)
		.slice(0, MAX_ID_SUGGESTIONS)
		.map((item) => item.id);
	const hint = suggestions.length > 0 ? `Did you mean: ${suggestions.join(', ')}\n` : '';
	return new Error(`Unknown agent task: ${outputId}\n${hint}List agents with agent:// or history://`);
}

// info 调用会话的工件目录锚点（无线程时 undefined，退注册表全量目录）
function agentPreferredDir(context?: ResolveContext): string | undefined {
	const threadId = context?.session?.threadId ?? context?.sessionId ?? '';
	return threadId ? resolveThreadArtifactsDir(threadId) : undefined;
}

// info seance 作用域目录（只读被咨询会话自己的产物树，缺省为 undefined）
function seanceDirOf(context?: ResolveContext): string | undefined {
	return context?.seanceSourceArtifactsDir;
}

// info 目录前缀判定（大小写不敏感，兼容 Windows 路径分隔符）
function isInsideDir(dir: string, filePath: string): boolean {
	const base = dir.replace(/[\\/]+$/, '').toLowerCase();
	const target = filePath.toLowerCase();
	return target === base || target.startsWith(`${base}/`) || target.startsWith(`${base}\\`);
}

/**
 * 枚举磁盘产物转录（id → 路径）。
 * seance 作用域存在时仅保留该目录内的产物（就地只读，不外泄其他会话产物树）。
 * @param preferredDir 调用工件目录
 * @param context 读上下文
 * @returns id → 路径；不可读返回 undefined
 */
async function listOutputTranscripts(
	preferredDir: string | undefined,
	context?: ResolveContext,
): Promise<Map<string, string> | undefined> {
	const seanceDir = seanceDirOf(context);
	try {
		const files = await sessionFilesFromDisk(seanceDir ?? preferredDir);
		if (!seanceDir) {
			return files;
		}
		const scoped = new Map<string, string>();
		for (const [id, filePath] of files) {
			if (isInsideDir(seanceDir, filePath)) {
				scoped.set(id, filePath);
			}
		}
		return scoped;
	} catch {
		// info 磁盘不可读：无磁盘兜底
		return undefined;
	}
}

/** 磁盘产物扫描结果（产物路径 + 同目录 sidecar + 可用 id 集合） */
interface DiskOutputScan {
	/** `<id>.md` 产物路径（未命中缺省） */
	foundPath?: string;
	/** 同目录 `<id>.json` sidecar 路径（仅与产物同目录才配对） */
	jsonPath?: string;
	/** 扫描到的可用 id（未知错误的候选池） */
	availableIds: Set<string>;
}

/**
 * 扫描目标 id 的磁盘产物（`<id>.md` + 同目录 `<id>.json` sidecar 配对）。
 * @param preferredDir 调用工件目录
 * @param id 目标 id（大小写不敏感，精确 id 优先）
 * @param context 读上下文
 * @returns 扫描结果（未命中时仅给可用 id 集合）
 */
async function findDiskOutput(
	preferredDir: string | undefined,
	id: string,
	context?: ResolveContext,
): Promise<DiskOutputScan> {
	const files = await listOutputTranscripts(preferredDir, context);
	const availableIds = new Set(files?.keys() ?? []);
	if (!files) {
		return { availableIds };
	}
	const lower = id.toLowerCase();
	let foundPath: string | undefined;
	let foundId: string | undefined;
	for (const [candidateId, filePath] of files) {
		if (candidateId === id) {
			foundPath = filePath;
			foundId = candidateId;
			break;
		}
		if (candidateId.toLowerCase() === lower && !foundPath) {
			foundPath = filePath;
			foundId = candidateId;
		}
	}
	if (!foundPath || !foundId) {
		return { availableIds };
	}
	// info sidecar 与产物必须同目录配对（同名异目录的另一会话产物不得串用）
	if (foundPath.endsWith('.md')) {
		const sidecar = path.join(path.dirname(foundPath), `${foundId}.json`);
		try {
			await fs.stat(sidecar);
			return { foundPath, jsonPath: sidecar, availableIds };
		} catch {
			// info sidecar 缺失：JSON 提取回落产物正文
		}
	}
	return { foundPath, availableIds };
}

/**
 * 运行中任务的进度视图 markdown（实时输出 + 转录分节 + 最新 assistant 文本）。
 * 结果未发布期间读取本视图兜底（迫使 read 走 resolve 加状态标注而非 locate）。
 * @param task 任务视图
 * @returns 进度 markdown
 */
function renderProgressView(task: IdeAgentTaskView): string {
	// info 对话骨架转录中的非空 assistant 轮次：末轮作最新文本，其余作历史分节
	const assistantTexts = (task.transcript ?? [])
		.filter((message) => message.role === 'assistant' && message.content.trim() !== '')
		.map((message) => message.content);
	const sections = assistantTexts.slice(0, -1);
	const lastText = assistantTexts.length > 0 ? assistantTexts[assistantTexts.length - 1] : undefined;
	const progress = task.liveOutput?.trim();
	const lines = [
		`# ${task.title}`,
		'',
		`状态：${task.status}（运行中输出为实时进度，非最终结果）`,
		'',
		progress ? '## 实时输出' : '（暂无实时输出）',
	];
	if (progress) {
		lines.push('', progress);
	}
	if (sections.length > 0) {
		lines.push('', '## 转录分节');
		sections.forEach((data, index) => {
			lines.push('', `### 分节 ${index + 1}`, '', data);
		});
	}
	if (lastText) {
		lines.push('', '## 最新 assistant 文本', '', lastText);
	}
	if (!progress && sections.length === 0 && !lastText) {
		lines.push('', '（尚无产出）');
	}
	return lines.join('\n');
}

/**
 * 解析读取横幅：被新轮取代与已停止墓碑两种状态文案分立。
 * @param task 任务视图
 * @returns 横幅文本（无横幅返回空串）
 */
function resolveReadBanner(task: IdeAgentTaskView): string {
	// info 被新轮取代：已发布产物早于当前运行轮（区别于已停止墓碑）
	if (task.superseded) {
		return '> ⚠ 该任务已被取代（正在运行新一轮），以下内容为上一轮已发布输出。\n\n';
	}
	// info 已停止墓碑：任务被显式终止，输出为停止前的历史内容
	if (task.status === 'stopped') {
		return '> ⚠ 该任务已停止（墓碑），以下为停止前的历史输出。\n\n';
	}
	return '';
}

/**
 * 构造 markdown 资源（字节大小 + 来源说明 + 可选源文件路径）。
 * @param href 规范 URL
 * @param content 内容
 * @param extra 附加字段（notes/sourcePath）
 * @returns 资源
 */
function markdownResource(
	href: string,
	content: string,
	extra?: { notes?: string[]; sourcePath?: string },
): InternalResource {
	return {
		url: href,
		content,
		contentType: 'text/markdown',
		size: Buffer.byteLength(content, 'utf-8'),
		...(extra?.notes && extra.notes.length > 0 ? { notes: extra.notes } : {}),
		...(extra?.sourcePath ? { sourcePath: extra.sourcePath } : {}),
	};
}

/**
 * 单目标投递回执文案（失败/唤醒复活/常规投递三态，保留 outcome 令牌便于排查）。
 * @param receipt 投递回执
 * @returns 回执文本
 */
function formatSingleReceipt(receipt: IrcDeliveryReceipt): string {
	if (receipt.outcome === 'failed') {
		return `Failed: ${receipt.to} 无法接收消息${receipt.error ? ` - ${receipt.error}` : ''}。`;
	}
	if (receipt.outcome === 'revived') {
		return `已排队投递至 ${receipt.to}（休眠中已唤醒，${receipt.outcome}）。`;
	}
	return `已投递至 ${receipt.to}（${receipt.outcome}）。`;
}

/**
 * 广播投递回执文案（摘要 + 逐条结果行，人类可读而非 JSON 倾倒）。
 * @param receipts 逐目标回执
 * @param targetCount 广播目标数
 * @returns 回执文本
 */
function formatBroadcastReceipt(receipts: readonly IrcDeliveryReceipt[], targetCount: number): string {
	if (targetCount === 0) {
		return 'No live peers to broadcast to.';
	}
	const delivered = receipts.filter((receipt) => receipt.outcome !== 'failed').length;
	const lines = [`Broadcast delivered to ${delivered} of ${targetCount} peer(s).`];
	for (const receipt of receipts) {
		lines.push(
			receipt.outcome === 'failed'
				? `- ${receipt.to}: failed${receipt.error ? ` → ${receipt.error}` : ''}`
				: `- ${receipt.to}: ${receipt.outcome}`,
		);
	}
	return lines.join('\n');
}

/**
 * agent:// 协议 handler。
 */
export class IdeAgentUrlHandler implements ProtocolHandler {
	readonly scheme = 'agent';
	readonly spec: SchemeSpec = {
		backing: 'virtual',
		selectors: 'lines',
		immutable: true,
		// info 磁盘产物可定位（渲染层超链接）；被取代任务 locate 返 null 保证走横幅分支
		linkable: true,
		// info IRC 写投递：verbatim 原文、coordination 变更类别、read 审批档（对等通信不触发工作区写审批）
		write: { via: 'handler', payload: 'verbatim', scope: 'coordination', tier: () => 'read' },
	};

	/** 文档面：恒广告子代理任务索引；跨实例开启时追加远端读取/投递入口 */
	promptDoc(): string | undefined {
		if (crossInstanceProvider?.isEnabled()) {
			return `${AGENT_PROMPT_DOC}\n${CROSS_INSTANCE_PROMPT_DOC}`;
		}
		return AGENT_PROMPT_DOC;
	}

	/**
	 * 解析子代理资源：索引 / 单任务输出 / JSON 字段提取。
	 * 运行中任务给进度视图；被取代与已停止任务前置各自横幅。
	 * @param url 已解析 URL
	 * @param context 调用上下文（工件目录与 seance 作用域数据源）
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const taskId = url.rawHost || url.hostname;
		// info 跨实例任务消息：peers 名单与 pid 形目标先于本地任务解析（关闭时整段跳过，回退本实例）
		const cross = crossInstanceProvider;
		if (cross?.isEnabled()) {
			if (taskId === 'peers') {
				const content = renderCrossInstanceRoster({
					localPid: cross.localPid(),
					peers: cross.listPeers(),
				});
				return markdownResource(url.href, `${content}\n`, { notes: ['Source: cross-instance peers'] });
			}
			const remote = resolveCrossInstanceUrl({
				host: taskId,
				segments: parseJsonPathSegments(url),
			});
			if (remote && remote.address.pid !== cross.localPid()) {
				return this.resolveRemotePeer({
					url,
					address: remote.address,
					cross,
					segments: remote.segments,
				});
			}
		}
		if (!subAgentProvider) {
			throw new Error('agent:// 子代理记录提供方未注入（装配侧未接线）。');
		}
		const preferredDir = agentPreferredDir(context);
		// info 裸 agent://：任务索引（内存注册表 + 磁盘产物跨会话合并）
		if (!taskId) {
			const tasks = subAgentProvider.listTasks();
			const knownIds = new Set(tasks.map((task) => task.id.toLowerCase()));
			const lines = tasks.map((task) => `- agent://${task.id} — ${task.title}（${task.status}）`);
			const diskFiles = await listOutputTranscripts(preferredDir, context);
			if (diskFiles) {
				for (const id of diskFiles.keys()) {
					if (!knownIds.has(id.toLowerCase())) {
						lines.push(`- agent://${id} — ${id}（磁盘转录）`);
					}
				}
			}
			const content = `# 子代理任务索引\n\n${lines.length > 0 ? lines.join('\n') : '（暂无子代理任务）'}\n`;
			return markdownResource(url.href, content);
		}
		// info agent://all 只写不读（广播目标不是任务 id，读取时给写入引导）
		if (taskId === 'all') {
			throw new Error('agent://all is write-only; use it to broadcast a message.');
		}
		const extraction = hasPathExtraction(url);
		const task = subAgentProvider.getTask(taskId);
		// info 磁盘产物扫描（惰性单次：提取/内存缺失/取代/终态分支触发，运行中进度读取不白扫磁盘）
		let scanCache: DiskOutputScan | undefined;
		const scanOutput = async (): Promise<DiskOutputScan> => {
			if (!scanCache) {
				scanCache = await findDiskOutput(preferredDir, taskId, context);
			}
			return scanCache;
		};
		// info JSON 路径提取：sidecar → 内存结果 → 产物正文（提取不加横幅，value 形态原样返回）
		if (extraction) {
			const scan = await scanOutput();
			const segments = parseJsonPathSegments(url);
			let jsonValue: unknown;
			let parsed = false;
			let sourcePath: string | undefined;
			// info 同目录 sidecar 是发布期结构化产物，优先于内存结果与产物正文
			if (scan.jsonPath) {
				try {
					jsonValue = JSON.parse(await fs.readFile(scan.jsonPath, 'utf-8'));
					parsed = true;
					sourcePath = scan.jsonPath;
				} catch {
					// info sidecar 损坏或半写：回落下一数据源
				}
			}
			if (!parsed && task?.result) {
				const fromResult = parseResultJson(task.result);
				if (fromResult) {
					jsonValue = fromResult;
					parsed = true;
				}
			}
			if (!parsed && scan.foundPath && scan.foundPath.endsWith('.md')) {
				try {
					jsonValue = JSON.parse(await fs.readFile(scan.foundPath, 'utf-8'));
					parsed = true;
					sourcePath = scan.foundPath;
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					throw new Error(`Output ${taskId} is not valid JSON: ${message}`);
				}
			}
			if (!parsed) {
				// info 内存与磁盘均无该 id：未知任务候选引导
				if (!task && !scan.foundPath) {
					const candidates = [...scan.availableIds, ...subAgentProvider.listTasks().map((item) => item.id)];
					throw notFoundError(taskId, candidates);
				}
				// info 运行中任务尚无发布产物：提取需要已发布输出，进度视图才是可读入口
				if (task && (task.status === 'running' || task.status === 'waiting_input')) {
					throw new Error(
						`Output ${taskId} is not published yet (status: ${task.status}); read agent://${taskId} for its progress.`,
					);
				}
				if (task) {
					throw new Error(`agent://${taskId} 的结果不是 JSON，无法按路径提取。可直接读取 agent://${taskId} 全文。`);
				}
				// info 仅磁盘命中且非 JSON 产物（会话转录/纯文本产物）
				throw new Error(`Output ${taskId} is not valid JSON: 产物不是 JSON 输出。`);
			}
			const extracted = extractJsonValue(jsonValue, segments);
			if (extracted === undefined) {
				throw new Error(`agent://${taskId} 结果中不存在路径 ${segments.join('/')}。`);
			}
			const notes = [`Extracted: /${segments.join('/')}`];
			if (sourcePath) {
				notes.push(`Source: ${path.basename(sourcePath)}`);
			}
			if (typeof extracted === 'string') {
				return {
					url: url.href,
					content: extracted,
					contentType: 'text/markdown',
					size: Buffer.byteLength(extracted, 'utf-8'),
					...(sourcePath ? { sourcePath } : {}),
					notes,
					shape: 'value',
					immutable: true,
				};
			}
			const text = safeJsonText(extracted);
			return {
				url: url.href,
				content: text,
				contentType: 'application/json',
				size: Buffer.byteLength(text, 'utf-8'),
				...(sourcePath ? { sourcePath } : {}),
				notes,
				shape: 'value',
				immutable: true,
			};
		}
		// info 内存无该任务：磁盘产物兜底，否则给模糊候选与双索引导航
		if (!task) {
			const scan = await scanOutput();
			if (scan.foundPath) {
				const diskContent = `# ${taskId}\n\n- source: 磁盘转录（该 agent 会话已不在内存）\n\n${await fs.readFile(scan.foundPath, 'utf-8')}\n`;
				return markdownResource(url.href, diskContent, {
					notes: ['Source: on-disk transcript (read-only)'],
					sourcePath: scan.foundPath,
				});
			}
			const candidates = [...scan.availableIds, ...subAgentProvider.listTasks().map((item) => item.id)];
			throw notFoundError(taskId, candidates);
		}
		// info 被新轮取代：读上一轮已发布输出（运行中进度转由 history://<id> 承载）
		if (task.superseded) {
			const scan = await scanOutput();
			const published = task.result ?? (scan.foundPath ? await fs.readFile(scan.foundPath, 'utf-8') : undefined);
			if (published !== undefined) {
				const content = `${resolveReadBanner(task)}# ${task.title}\n\n${published}\n`;
				return markdownResource(url.href, content, {
					notes: [`Superseded: ${taskId} is running a newer turn`],
					...(scan.foundPath ? { sourcePath: scan.foundPath } : {}),
				});
			}
		}
		// info 运行中：进度视图兜底（转录分节 + 最新文本 + 实时输出，非最终结果；本分支恒无横幅）
		if (task.status === 'running' || task.status === 'waiting_input') {
			const content = renderProgressView(task);
			return markdownResource(url.href, content, {
				notes: [`No published output; progress from transcript (${task.status})`],
			});
		}
		// info 终态：结果正文（已停止任务加墓碑横幅，sidecar 存在时给源文件定位）
		const content = `${resolveReadBanner(task)}# ${task.title}\n\n${task.result ?? '（无结果输出）'}\n`;
		const terminalScan = await scanOutput();
		return markdownResource(url.href, content, {
			notes: ['Source: subagent record (live)'],
			// info 源文件定位优先产物正文（渲染层可直接打开转录），sidecar 缺省时退回结构化产物
			...(terminalScan.foundPath ? { sourcePath: terminalScan.foundPath } : {}),
		});
	}

	/**
	 * 读取远端实例的主代理状态或子代理已发布输出。
	 * 实例不可达、子代理不存在或输出缺失均给出明确失败，不做静默回退。
	 * @param input 读取入参（URL、远端地址、跨实例提供方、JSON 提取段）
	 * @returns 读取资源（主代理状态或子代理输出）
	 */
	private async resolveRemotePeer(input: {
		url: InternalUrl;
		address: PeerAddress;
		cross: CrossInstanceProvider;
		segments: readonly string[];
	}): Promise<InternalResource> {
		const { url, address, cross, segments } = input;
		const peer = cross.getPeer(address.pid);
		if (!peer) {
			throw new Error(`实例 ${address.pid} 不可达（不在本项目活跃名单）。可用 agent://peers 查看实例。`);
		}
		const owner = formatInstanceOwner(address);
		// info 主代理：只给实例状态与子代理名单，不承载 JSON 输出
		if (!address.id) {
			if (segments.length > 0) {
				throw new Error(`agent://${address.pid} 是主代理，不支持 JSON 路径提取。`);
			}
			const summary = renderCrossInstancePeerSummary({ localPid: cross.localPid(), peer });
			return markdownResource(url.href, `${summary}\n`, {
				notes: [`Source: cross-instance instance ${address.pid}`],
			});
		}
		const agent = peer.agents.find((item) => item.id === address.id);
		if (!agent) {
			throw new Error(
				`实例 ${address.pid} 中不存在子代理 ${address.id}。可用 agent://${address.pid} 查看其子代理。`,
			);
		}
		const output = await cross.readPeerOutput(address.pid, address.id);
		// info JSON 提取：优先结构化 sidecar，其次解析正文 JSON
		if (segments.length > 0) {
			if (!output) {
				throw new Error(`子代理 ${owner} 暂无已发布输出，无法按路径提取。`);
			}
			const jsonValue = output.json ?? parseResultJson(output.md);
			if (jsonValue === undefined) {
				throw new Error(`子代理 ${owner} 的输出不是 JSON，无法按路径提取。`);
			}
			const extracted = extractJsonValue(jsonValue, segments);
			if (extracted === undefined) {
				throw new Error(`agent://${owner} 结果中不存在路径 ${segments.join('/')}。`);
			}
			const text = typeof extracted === 'string' ? extracted : safeJsonText(extracted);
			return {
				url: url.href,
				content: text,
				contentType: typeof extracted === 'string' ? 'text/markdown' : 'application/json',
				size: Buffer.byteLength(text, 'utf-8'),
				notes: [`Extracted: /${segments.join('/')}`, `Owner: ${owner}`],
				shape: 'value',
				immutable: true,
			};
		}
		if (!output || !output.md.trim()) {
			throw new Error(`子代理 ${owner} 暂无已发布输出（状态：${agent.status}）。`);
		}
		const content = `# ${address.id}（实例 ${address.pid}）\n\n- 归属：${owner}\n- 状态：${agent.status}\n\n${output.md}\n`;
		return markdownResource(url.href, content, {
			notes: [`Source: cross-instance instance ${address.pid}`],
			sourcePath: output.paths.md,
		});
	}

	/**
	 * 定位 `<id>.md` 磁盘产物：`all`/JSON 提取段/被取代任务/缺失 id 返回 null。
	 * @param url 已解析 URL
	 * @param context 调用上下文
	 * @returns 产物路径或 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext): Promise<string | null> {
		const taskId = url.rawHost || url.hostname;
		if (!taskId) {
			throw new Error('agent:// URL requires an output ID: agent://<taskId>');
		}
		// info 跨实例名单与远端地址为虚拟资源，无本机承载文件
		const cross = crossInstanceProvider;
		if (cross?.isEnabled()) {
			if (taskId === 'peers') {
				return null;
			}
			const remote = resolveCrossInstanceUrl({ host: taskId, segments: [] });
			if (remote && remote.address.pid !== cross.localPid()) {
				return null;
			}
		}
		// info 广播与 JSON 提取无本地承载文件（提取由 handler 渲染 value）
		if (taskId === 'all' || hasPathExtraction(url)) {
			return null;
		}
		// info 被新轮取代时返 null：读路径必须走 resolve 才能看到取代横幅
		if (subAgentProvider?.getTask(taskId)?.superseded) {
			return null;
		}
		const scan = await findDiskOutput(agentPreferredDir(context), taskId, context);
		return scan.foundPath ?? null;
	}

	/**
	 * 任务 id 补全候选（内存任务 + 磁盘产物合并，与 resolve 同口径）。
	 * @param _query 未用查询
	 * @param context 调用上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<Array<{ value: string; description?: string }>> {
		const options: Array<{ value: string; description?: string }> = [];
		const known = new Set<string>();
		// info 跨实例开启时补 peers 与远端子代理候选（归属 pid 展示）
		const cross = crossInstanceProvider;
		if (cross?.isEnabled()) {
			options.push({ value: 'peers', description: '项目内其他实例' });
			for (const peer of cross.listPeers()) {
				for (const agent of peer.agents) {
					const value = `${peer.pid}/${agent.id}`;
					if (!known.has(value.toLowerCase())) {
						known.add(value.toLowerCase());
						options.push({ value, description: `实例 ${peer.pid} · ${agent.status}` });
					}
				}
			}
		}
		if (!subAgentProvider) return options;
		for (const task of subAgentProvider.listTasks()) {
			if (!known.has(task.id.toLowerCase())) {
				known.add(task.id.toLowerCase());
				options.push({ value: task.id, description: `${task.title}（${task.status}）` });
			}
		}
		const diskFiles = await listOutputTranscripts(agentPreferredDir(context), context);
		if (diskFiles) {
			for (const id of diskFiles.keys()) {
				if (!known.has(id.toLowerCase())) {
					known.add(id.toLowerCase());
					options.push({ value: id, description: '磁盘转录' });
				}
			}
		}
		return options;
	}

	/**
	 * IRC 写投递：`agent://<id>` 单目标 / `agent://all` 广播（仅主代理，?progress 进度标记）。
	 * @param url 已解析 URL
	 * @param content 消息正文
	 * @param context 写上下文
	 * @returns 写结果（回执文本 + isError）
	 */
	async write(url: InternalUrl, content: string, context?: WriteContext): Promise<InternalWriteResult> {
		// info 本地引用：模块级可变量在回调内不再保持收窄
		const provider = ircProvider;
		if (!provider) {
			throw new Error('agent:// 写通道未接线（IRC 发送提供方未注入）。');
		}
		const sender = provider.resolveSenderId(context);
		const gate = provider.canSend(sender, context);
		// info 鉴权拒绝按错误回执置 isError：写失败必须可辨识，模型不误判为已投递
		if (!gate.ok) {
			return {
				content: [{ type: 'text', text: gate.error ?? 'IRC 发送被拒绝。' }],
				isError: true,
			};
		}
		const target = url.rawHost || url.hostname;
		if (!target) {
			throw new Error('agent:// URL requires a recipient: agent://<id>');
		}
		// info ?progress 是单目标进度更新；广播不接受进度标记
		const progress = url.searchParams.has('progress');
		if (progress && target === 'all') {
			throw new Error('agent://all broadcasts cannot be ?progress updates.');
		}
		if (!content.trim()) {
			throw new Error('agent:// messages require non-empty content.');
		}
		const options: IrcSendOptions | undefined = progress ? { progress: true } : undefined;
		// info 跨实例任务消息：pid 形目标经 mesh 投递并回执归属；不可达明确失败
		const cross = crossInstanceProvider;
		if (cross?.isEnabled() && target !== 'all') {
			if (target === 'peers') {
				return {
					content: [{ type: 'text', text: 'agent://peers 只读：用 write agent://<pid> 向具体实例投递。' }],
					isError: true,
				};
			}
			const crossUrl = resolveCrossInstanceUrl({ host: target, segments: parseJsonPathSegments(url) });
			if (crossUrl && crossUrl.address.pid !== cross.localPid()) {
				if (crossUrl.segments.length > 0) {
					throw new Error('agent:// message target cannot have a JSON-path suffix.');
				}
				const peer = cross.getPeer(crossUrl.address.pid);
				// info 实例不可达：直接失败且零投递，不让模型误判为已送达
				if (!peer) {
					return {
						content: [
							{
								type: 'text',
								text: `实例 ${crossUrl.address.pid} 不可达（不在本项目活跃名单）。可用 agent://peers 查看实例。`,
							},
						],
						isError: true,
					};
				}
				const remoteTarget = formatInstanceOwner(crossUrl.address);
				const receipt = await provider.send(sender, remoteTarget, content, options);
				return {
					content: [
						{ type: 'text', text: `${formatSingleReceipt(receipt)}（归属：实例 ${crossUrl.address.pid}）` },
					],
					isError: receipt.outcome === 'failed',
				};
			}
		}
		// info 消息目标不接受 JSON 路径后缀（提取段只属于读路径）
		if (hasPathExtraction(url)) {
			throw new Error('agent:// message target cannot have a JSON-path suffix.');
		}
		// info 广播：仅主代理可发起（子代理/advisor 拒绝并指向显式单目标），再向可见对等方全员投递
		if (target === 'all') {
			const broadcastGate = provider.canBroadcast(sender);
			// info 越权广播按错误回执返回且零投递，模型不误判为已广播
			if (!broadcastGate.ok) {
				return {
					content: [{ type: 'text', text: broadcastGate.error ?? 'agent://all 广播被拒绝。' }],
					isError: true,
				};
			}
			const targets = provider.broadcastTargets(sender);
			const broadcastOptions: IrcSendOptions = { ...options, broadcast: true };
			const receipts = await Promise.all(
				targets.map((to) => provider.send(sender, to, content, broadcastOptions)),
			);
			return {
				content: [{ type: 'text', text: formatBroadcastReceipt(receipts, targets.length) }],
				isError: targets.length > 0 && receipts.every((receipt) => receipt.outcome === 'failed'),
			};
		}
		const receipt = await provider.send(sender, target, content, options);
		return {
			content: [{ type: 'text', text: formatSingleReceipt(receipt) }],
			isError: receipt.outcome === 'failed',
		};
	}
}
