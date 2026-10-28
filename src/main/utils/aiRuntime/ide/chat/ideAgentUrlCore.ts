/**
 * agent:// 协议 handler：子代理输出读取 + 运行中进度视图。
 *
 * URL 形态：
 * - agent://：子代理任务索引
 * - agent://<taskId>：任务输出 markdown（运行中给进度视图兜底）
 * - agent://<taskId>/<jsonPath>：终态结果 JSON 字段提取（value 形态）
 *
 * 数据源经 SubAgentRecordProvider 缝注入（对接 subAgentCore 注册表）。
 * 上游 IRC 写消息通道 yuna 无对等物（无 IRC 子系统），写路径不提供；
 * superseded 语义由 yuna tombstone 机制等价承载（provider 侧判定）。
 *
 * 跨会话枚举：内存 subAgentRegistry 为主源；磁盘转录（`<userData>/subagent_transcripts/`）为兜底源，
 * 内存无该 agent 时按磁盘转录读取（双源，见 ideHistoryUrlCore 同款语义）。
 */
import * as fs from 'node:fs/promises';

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

/** 子代理任务条目（provider 供给的最小形状） */
export interface IdeAgentTaskView {
	/** 任务 id */
	id: string;
	/** 展示标题 */
	title: string;
	/** 状态（running/waiting_input/finished/failed/aborted 等） */
	status: string;
	/** 终态结果文本（终态才有） */
	result?: string;
	/** 运行中实时输出（进度视图兜底源） */
	liveOutput?: string;
	/** 已被墓碑/取代标记（读路径给 superseded 横幅） */
	superseded?: boolean;
	/** 只读会话标记（只读聚焦会话任务为 true） */
	readOnly?: boolean;
}

/** 子代理记录提供方缝（subAgentCore 适配器实现） */
export interface SubAgentRecordProvider {
	/** 全部任务视图（呈现顺序由提供方负责） */
	listTasks(): IdeAgentTaskView[];
	/** 按 id 查任务；不存在返回 undefined */
	getTask(taskId: string): IdeAgentTaskView | undefined;
}

/** IRC 发送提供方缝（装配侧接线；解耦总线/注册表/鉴权链） */
export interface IrcSendProvider {
	/** 解析当前调用会话的发送者 agent id */
	resolveSenderId(context?: ResolveContext | WriteContext): string;
	/** 鉴权链校验（registry + 启用开关 + taskDepth 门禁） */
	canSend(senderId: string, context?: ResolveContext | WriteContext): { ok: boolean; error?: string };
	/** 单目标投递（返回四态回执） */
	send(from: string, to: string, body: string): Promise<IrcDeliveryReceipt>;
	/** 广播目标列表（agent://all） */
	broadcastTargets(senderId: string): string[];
}

/** 进程级提供方（装配侧注入） */
let subAgentProvider: SubAgentRecordProvider | undefined;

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
 * 按点分路径提取对象/数组字段值（支持数字索引段，如 `items.0.name`）。
 * @param source 源对象
 * @param jsonPath 点分路径
 * @returns 提取值；路径不存在 undefined
 */
function extractJsonPath(source: Record<string, unknown>, jsonPath: string): unknown {
	let current: unknown = source;
	for (const segment of jsonPath.split('.')) {
		if (current === null || current === undefined) return undefined;
		// info 数组索引段：纯数字按索引取
		if (Array.isArray(current)) {
			const index = Number(segment);
			if (!Number.isInteger(index)) return undefined;
			current = current[index];
			continue;
		}
		if (typeof current !== 'object') return undefined;
		current = (current as Record<string, unknown>)[segment];
	}
	return current;
}

// info 调用会话的工件目录锚点（无线程时 undefined，退注册表全量目录）
function agentPreferredDir(context?: ResolveContext): string | undefined {
	const threadId = context?.session?.threadId ?? context?.sessionId ?? '';
	return threadId ? resolveThreadArtifactsDir(threadId) : undefined;
}

// info 磁盘转录 id → 路径映射（不可读返回 undefined）
async function listDiskAgentFiles(preferredDir: string | undefined): Promise<Map<string, string> | undefined> {
	try {
		return await sessionFilesFromDisk(preferredDir);
	} catch {
		return undefined;
	}
}

// info 按 id 查磁盘转录（大小写不敏感）
async function findDiskAgentFile(
	preferredDir: string | undefined,
	id: string,
): Promise<{ id: string; path: string } | undefined> {
	const files = await listDiskAgentFiles(preferredDir);
	if (!files) {
		return undefined;
	}
	const lower = id.toLowerCase();
	for (const [candidateId, filePath] of files) {
		if (candidateId.toLowerCase() === lower) {
			return { id: candidateId, path: filePath };
		}
	}
	return undefined;
}

/**
 * 运行中任务的进度视图 markdown（读兜底：迫使 read 走 resolve 加横幅而非 locate）。
 * @param task 任务视图
 * @returns 进度 markdown
 */
function renderProgressView(task: IdeAgentTaskView): string {
	const progress = task.liveOutput?.trim();
	return [
		`# ${task.title}`,
		'',
		`状态：${task.status}（运行中输出为实时进度，非最终结果）`,
		'',
		progress ? `## 实时输出\n\n${progress}` : '（暂无实时输出）',
	].join('\n');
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
		// info IRC 写投递：verbatim 原文、coordination 变更类别、read 审批档（对等通信不触发工作区写审批）
		write: { via: 'handler', payload: 'verbatim', scope: 'coordination', tier: () => 'read' },
	};

	/** 文档面：恒广告（子代理任务索引恒可用） */
	promptDoc(): string | undefined {
		return AGENT_PROMPT_DOC;
	}

	/**
	 * 解析子代理资源：索引 / 单任务输出 / JSON 字段提取。
	 * 运行中任务给进度视图；superseded 任务前置横幅。
	 * @param url 已解析 URL
	 * @param _context 未用上下文（数据源进程级绑定）
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		if (!subAgentProvider) {
			throw new Error('agent:// 子代理记录提供方未注入（装配侧未接线）。');
		}
		const preferredDir = agentPreferredDir(context);
		const taskId = url.rawHost || url.hostname;
		// info 裸 agent://：任务索引（内存注册表 + 磁盘转录跨会话合并）
		if (!taskId) {
			const tasks = subAgentProvider.listTasks();
			const knownIds = new Set(tasks.map((task) => task.id.toLowerCase()));
			const lines = tasks.map((task) => `- agent://${task.id} — ${task.title}（${task.status}）`);
			const diskFiles = await listDiskAgentFiles(preferredDir);
			if (diskFiles) {
				for (const id of diskFiles.keys()) {
					if (!knownIds.has(id.toLowerCase())) {
						lines.push(`- agent://${id} — ${id}（磁盘转录）`);
					}
				}
			}
			const content = `# 子代理任务索引\n\n${lines.length > 0 ? lines.join('\n') : '（暂无子代理任务）'}\n`;
			return { url: url.href, content, contentType: 'text/markdown', immutable: true };
		}
		const task = subAgentProvider.getTask(taskId);
		if (!task) {
			// info 磁盘兜底：内存无该 agent 时读取其磁盘转录（跨会话）
			const disk = await findDiskAgentFile(preferredDir, taskId);
			if (!disk) {
				throw new Error(`Unknown agent task: ${taskId}。可用任务见 agent:// 索引。`);
			}
			const diskContent = `# ${disk.id}\n\n- source: 磁盘转录（该 agent 会话已不在内存）\n\n${await fs.readFile(disk.path, 'utf-8')}\n`;
			return {
				url: url.href,
				content: diskContent,
				contentType: 'text/markdown',
				size: Buffer.byteLength(diskContent, 'utf-8'),
				immutable: true,
			};
		}
		// info superseded 横幅（墓碑/被取代任务）
		const banner = task.superseded ? `> ⚠ 该任务已被取代，以下内容为历史输出。\n\n` : '';
		// info JSON 路径提取：<taskId>/<path>，value 形态原样返回（无分页）
		const rawPathname = url.rawPathname ?? url.pathname;
		if (rawPathname && rawPathname !== '/') {
			const jsonPath = decodeURIComponent(rawPathname.slice(1));
			const resultJson = task.result ? parseResultJson(task.result) : undefined;
			if (!resultJson) {
				throw new Error(`agent://${taskId} 的结果不是 JSON，无法按路径提取。可直接读取 agent://${taskId} 全文。`);
			}
			const value = extractJsonPath(resultJson, jsonPath);
			if (value === undefined) {
				throw new Error(`agent://${taskId} 结果中不存在路径 ${jsonPath}。`);
			}
			const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
			return { url: url.href, content: `${banner}${text}`, contentType: 'text/plain', shape: 'value', immutable: true };
		}
		// info 运行中：进度视图兜底（非最终结果，明确标注）
		if (task.status === 'running' || task.status === 'waiting_input') {
			const content = `${banner}${renderProgressView(task)}`;
			return { url: url.href, content, contentType: 'text/markdown', immutable: true };
		}
		// info 终态：结果正文
		const content = `${banner}# ${task.title}\n\n${task.result ?? '（无结果输出）'}\n`;
		return {
			url: url.href,
			content,
			contentType: 'text/markdown',
			size: Buffer.byteLength(content, 'utf-8'),
			immutable: true,
		};
	}

	/**
	 * 任务 id 补全候选。
	 * @param _query 未用查询
	 * @param _context 未用上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, _context?: ResolveContext): Promise<Array<{ value: string; description?: string }>> {
		if (!subAgentProvider) return [];
		return subAgentProvider.listTasks().map((task) => ({ value: task.id, description: task.title }));
	}

	/**
	 * IRC 写投递：`agent://<id>` 单目标 / `agent://all` 广播。
	 * @param url 已解析 URL
	 * @param content 消息正文
	 * @param context 写上下文
	 * @returns 写结果（回执文本 + details）
	 */
	async write(url: InternalUrl, content: string, context?: WriteContext): Promise<InternalWriteResult | void> {
		if (!ircProvider) {
			throw new Error('agent:// 写通道未接线（IRC 发送提供方未注入）。');
		}
		const sender = ircProvider.resolveSenderId(context);
		const gate = ircProvider.canSend(sender, context);
		if (!gate.ok) {
			return { content: [{ type: 'text', text: gate.error ?? 'IRC 发送被拒绝。' }] };
		}
		const target = url.rawHost || url.hostname;
		// info 广播：向可见对等方全员投递，逐条回执
		if (target === 'all') {
			const receipts: IrcDeliveryReceipt[] = [];
			for (const to of ircProvider.broadcastTargets(sender)) {
				receipts.push(await ircProvider.send(sender, to, content));
			}
			return {
				content: [{ type: 'text', text: JSON.stringify(receipts) }],
			};
		}
		const receipt = await ircProvider.send(sender, target, content);
		return {
			content: [{ type: 'text', text: `[${receipt.outcome}] ${target}${receipt.error ? ` - ${receipt.error}` : ''}` }],
		};
	}
}
