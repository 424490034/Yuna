/**
 * history:// 协议 handler：IDE 会话转录（索引 + 单线程富转录 markdown）。
 *
 * URL 形态：
 * - history://：全部线程索引（id/status/kind/parent/最近活动五列）
 * - history://<threadId>：单线程富转录 markdown（Entry 标头 + 结构化消息体）
 * - history://current/full：当前分支全量转录（Entry 级渲染，保留压缩边界）
 * - history://current/compacted：当前分支折叠视图（模型上下文口径）
 *
 * 数据源经 HistoryRecordProvider 缝注入（对接 chatRpc 持久化快照，
 * 避免本模块反向依赖 chatRpc 大文件；装配侧每轮注入当前窗口快照视图）。
 * 富转录数据源优先级：provider 会话分支 entry → 调用上下文分支 entry →
 * provider 消息投影 → 会话 JSONL → 磁盘转录 → 运行中占位 → 未知 id 报错。
 * 只读聚焦会话（上下文携带 seanceSourceArtifactsDir）：磁盘兜底与补全
 * 仅扫该源目录，不追加注册表全量目录（跨会话产物不可见）。
 */
import * as fs from 'node:fs/promises';

import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
} from './ideUrlRouterTypes';
import { HISTORY_PROMPT_DOC } from './ideUrlPromptDocs';
import { sessionFilesFromDisk, artifactsDirsFromRegistry } from '../registry/registryHelpersCore';
import { resolveThreadArtifactsDir } from '../registry/sessionAnchorCore';
// info 磁盘 JSONL 会话流式读取（history:// 会话文件与磁盘回退的 entry 数据源）
import { visitEntriesFromFileStream } from '../session/sessionLoaderCore';
// info 当前分支视图（history://current/* 渲染数据源：全量不折叠 / 折叠两种口径）
import { deriveCurrentView } from '../session/sessionContextCore';
// info 会话 entry 判别联合与分支推断（富转录渲染的数据形状与分支投影）
import { buildBranch, type SessionEntry } from '../session/sessionEntriesCore';
// info 消息结构化内容块（tool-call/thinking/图片等富渲染的块联合类型）
import type { MessageContentBlock } from '../session/sessionMessageBlocksCore';

/** 非法 current 路由引导文案（仅 full/compacted 两个入口） */
const INVALID_CURRENT_ROUTE_MESSAGE =
	'Invalid history://current route; use exactly history://current/full or history://current/compacted.';

/**
 * 解析 history://current/<子路由>：合法返回视图名，非法子路由抛错引导。
 * 裸 history://current（无子路径）不进入当前分支视图，按普通线程 id 查找。
 * @param rawHref 原始输入串（读选择器已由路由器剥离）
 * @returns 'full' | 'compacted' | 非当前视图 null
 * @throws 子路由非法或携带查询/片段时抛出引导文案
 */
function currentViewRoute(rawHref: string): 'full' | 'compacted' | null {
	const match = /^history:\/\/([^/?#]+)(\/[^?#]*)?([?#].*)?$/.exec(rawHref);
	if (!match || match[1].toLowerCase() !== 'current') {
		return null;
	}
	const subpath = (match[2] ?? '').replace(/^\//, '');
	if (!subpath) {
		return null;
	}
	if (match[3] || (subpath !== 'full' && subpath !== 'compacted')) {
		throw new Error(INVALID_CURRENT_ROUTE_MESSAGE);
	}
	return subpath;
}

// info 判定 history://current/full 路由（当前会话分支全量，含压缩前原文）
export function isCurrentFullRoute(rawHref: string): boolean {
	return currentViewRoute(rawHref) === 'full';
}

// info 判定 history://current/compacted 路由（当前会话分支折叠视图，模型上下文口径）
export function isCurrentCompactedRoute(rawHref: string): boolean {
	return currentViewRoute(rawHref) === 'compacted';
}

/**
 * 时间差人性化（Ns/Nm/Nh/Nd ago；索引最近活动与运行中占位共用）。
 * @param timestamp 目标时间戳
 * @returns 人性化时间差
 */
function formatAgo(timestamp: number): string {
	const diffMs = Math.max(0, Date.now() - timestamp);
	const secs = Math.floor(diffMs / 1000);
	if (secs < 60) {
		return `${secs}s ago`;
	}
	const mins = Math.floor(secs / 60);
	if (mins < 60) {
		return `${mins}m ago`;
	}
	const hours = Math.floor(mins / 60);
	if (hours < 24) {
		return `${hours}h ago`;
	}
	return `${Math.floor(hours / 24)}d ago`;
}

/**
 * 反引号围栏（json 信息串）：围栏长度按正文最长反引号串 +1，防止正文破出。
 * @param text 围栏正文
 * @returns 带 json 信息串的围栏块
 */
function jsonFence(text: string): string {
	let longestRun = 0;
	for (const match of text.matchAll(/`+/g)) {
		longestRun = Math.max(longestRun, match[0].length);
	}
	const fence = '`'.repeat(Math.max(3, longestRun + 1));
	return `${fence}json\n${text}\n${fence}`;
}

/**
 * 安全 JSON 序列化（循环引用等异常回退 null 字面量）。
 * @param value 任意值
 * @param pretty 是否两缩进美化
 * @returns JSON 文本
 */
function safeJson(value: unknown, pretty: boolean): string {
	try {
		return (pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value)) ?? 'null';
	} catch {
		return 'null';
	}
}

/**
 * 渲染单个结构化内容块为转录行。
 * 图片只给元数据（base64 载荷不可读且会淹没转录）；
 * 超出已知块联合的服务端工具/回退/加密思考等形态按 JSON 围栏保真呈现。
 * @param lines 输出行数组
 * @param block 结构化内容块
 */
function renderContentBlock(lines: string[], block: MessageContentBlock): void {
	if (block.type === 'text') {
		lines.push(block.text);
		return;
	}
	if (block.type === 'thinking') {
		lines.push('<thinking>', block.text, '</thinking>');
		return;
	}
	if (block.type === 'tool-call') {
		lines.push(`#### tool call: ${block.toolName} (${block.toolCallId})`);
		lines.push(jsonFence(safeJson(block.input, true)));
		return;
	}
	if (block.type === 'tool-result') {
		lines.push(`#### tool result: ${block.toolName} (${block.toolCallId})`);
		lines.push(typeof block.output === 'string' ? block.output : jsonFence(safeJson(block.output, true)));
		return;
	}
	if (block.type === 'image') {
		lines.push(`[image: ${block.mediaType}, ${block.data.length} base64 chars omitted]`);
		return;
	}
	if (block.type === 'image-ref') {
		lines.push(`[image-ref: ${block.relPath}]`);
		return;
	}
	if (block.type === 'file-ref') {
		lines.push(`[file-ref: ${block.relPath}]`);
		return;
	}
	// info 超出已知块联合的形态（服务端工具/回退/加密思考等，本数据模型不产生但读盘容错保真）
	const foreign = block as unknown as { type?: unknown; data?: unknown; block?: unknown; from?: unknown; to?: unknown };
	// info 加密思考不可解密：只给长度标记，不倾倒不透明数据块
	if (foreign.type === 'redactedThinking') {
		const size = typeof foreign.data === 'string' ? foreign.data.length : 0;
		lines.push(`[redacted thinking: ${size} chars omitted]`);
		return;
	}
	// info 服务端工具：整块序列化（投影裁剪会丢掉检索结果等唯一副本）
	if (foreign.type === 'anthropicServerTool' || foreign.type === 'serverTool') {
		const payload = foreign.block as { type?: unknown } | undefined;
		lines.push(`#### server tool: ${typeof payload?.type === 'string' ? payload.type : String(foreign.type)}`);
		lines.push(jsonFence(safeJson(foreign.block, true)));
		return;
	}
	// info 提供方回退：只给两个模型的迁移标记
	if (foreign.type === 'fallback') {
		const from = foreign.from as { model?: unknown } | undefined;
		const to = foreign.to as { model?: unknown } | undefined;
		lines.push(
			`[provider fallback: ${typeof from?.model === 'string' ? from.model : '?'} to ${typeof to?.model === 'string' ? to.model : '?'}]`,
		);
		return;
	}
	lines.push(jsonFence(safeJson(block, true)));
}

/**
 * 渲染执行类消息体（bashExecution/pythonExecution 读盘容错形态）。
 * 本数据模型不产生该类消息，但外部导入的会话文件可能携带；
 * 按「状态行 + 输出」渲染，命令、退出码与取消态均不丢。
 * @param lines 输出行数组
 * @param role 消息角色
 * @param payload 宽松承载的消息载荷
 * @returns 按执行类渲染时 true
 */
function renderExecutionMessage(lines: string[], role: string, payload: Record<string, unknown>): boolean {
	if (role !== 'bashExecution' && role !== 'pythonExecution') {
		return false;
	}
	const source =
		typeof payload.command === 'string'
			? payload.command
			: typeof payload.code === 'string'
				? payload.code
				: '';
	const cancelled = payload.cancelled === true;
	const exitCode = typeof payload.exitCode === 'number' ? payload.exitCode : undefined;
	const status = cancelled
		? 'cancelled'
		: exitCode !== undefined && exitCode !== 0
			? `error · exit ${exitCode}`
			: 'ok';
	lines.push(`→ ${role}! ${source} ⇒ ${status}`);
	if (typeof payload.output === 'string' && payload.output) {
		lines.push('', payload.output);
	}
	return true;
}

/**
 * 渲染消息旁注元数据（单行紧凑 JSON 围栏，退出码/投递态等不丢）。
 * 压缩卡元数据跳过（其摘要即正文，重复渲染只会堆叠）。
 * @param lines 输出行数组
 * @param meta 旁注元数据
 */
function renderMetaFence(lines: string[], meta: unknown): void {
	if (meta === undefined || meta === null || typeof meta !== 'object') {
		return;
	}
	if ('compaction' in (meta as Record<string, unknown>)) {
		return;
	}
	lines.push('#### meta', '', jsonFence(safeJson(meta, false)), '');
}

/** 消息渲染输入（会话 entry 与 provider 投影消息的公共字段） */
interface MessageRenderInput {
	/** 正文 */
	content: string;
	/** 结构化内容块（富渲染数据源，可缺省） */
	blocks?: readonly MessageContentBlock[] | undefined;
	/** 思考纯文本（旧记录缺 blocks 时的思考兜底，可缺省） */
	thinking?: string | undefined;
}

/**
 * 渲染消息正文：结构化块优先，无块时思考纯文本与正文回退。
 * @param lines 输出行数组
 * @param message 消息渲染输入
 */
function renderMessageBody(lines: string[], message: MessageRenderInput): void {
	const blocks = message.blocks;
	// info 思考纯文本仅在结构化块未承载思考时前置渲染（避免同一段思考双份出现）
	const hasThinkingBlock = blocks?.some((block) => block.type === 'thinking') ?? false;
	if (!hasThinkingBlock && message.thinking && message.thinking.trim()) {
		lines.push('<thinking>', message.thinking, '</thinking>');
	}
	if (blocks && blocks.length > 0) {
		for (const block of blocks) {
			renderContentBlock(lines, block);
		}
		return;
	}
	if (message.content) {
		lines.push(message.content);
	}
}

/** marker 类 entry 集合（模型用量/标签/标题/模式等：单行紧凑 JSON 防转录膨胀） */
const MARKER_ENTRY_KINDS: ReadonlySet<string> = new Set([
	'model_usage',
	'label',
	'title_change',
	'mode_change',
	'model_change',
	'model_mention',
	'thinking_level_change',
	'custom',
]);

/**
 * 渲染单条 entry 的正文体（消息 / 压缩边界 / 重置边界 / 分叉摘要 / 裁剪记录 / 其余 JSON 围栏）。
 * @param lines 输出行数组
 * @param entry 会话 entry
 */
function renderEntryBody(lines: string[], entry: SessionEntry): void {
	if (entry.kind === 'message' || entry.kind === 'custom_message') {
		const status = entry.kind === 'message' && entry.status ? `（${entry.status}）` : '';
		lines.push(`### ${entry.role}${status}`, '');
		const payload = entry as unknown as Record<string, unknown>;
		// info 执行类消息走状态行渲染，其余消息走结构化块/正文
		if (!renderExecutionMessage(lines, entry.role, payload)) {
			renderMessageBody(lines, entry);
		}
		// info 旁注元数据附于正文之后（退出码、投递态等结构化旁注）
		renderMetaFence(lines, payload.meta);
		lines.push('');
		return;
	}
	// info 压缩边界：首个保留 entry + 压缩前 token 数 + 摘要正文
	if (entry.kind === 'compaction') {
		lines.push(
			'> Context window boundary: compaction',
			'',
			`First kept entry: ${entry.firstKeptEntryId}`,
			`Tokens before: ${entry.tokensBefore}`,
			'',
			entry.summary,
		);
		return;
	}
	if (entry.kind === 'reset_boundary') {
		lines.push('> Context window boundary: reset');
		return;
	}
	// info 分叉摘要：分叉锚点 entry + 摘要正文
	if (entry.kind === 'branch_summary') {
		lines.push(`From entry: ${entry.parentId ?? 'root'}`, '', entry.summary);
		return;
	}
	// info 预算裁剪：只列被裁剪条目索引（裁剪正文与原消息条目重复，避免转录重复堆叠）
	if (entry.kind === 'budget_trim') {
		const ids = entry.changes.map((change) => change.entryId).join(', ');
		lines.push('### budget trim', '', `- 裁剪条目：${ids || '—'}`);
		return;
	}
	// info marker 类与未知 kind 均以 JSON 围栏保真呈现（marker 单行限体积，未知保留完整结构）
	const payload = MARKER_ENTRY_KINDS.has(entry.kind) ? safeJson(entry, false) : safeJson(entry, true);
	lines.push(jsonFence(payload));
}

/**
 * 渲染 entry 序列正文：每条先给 `Entry <id> · <kind>` 标头与 Parent/Timestamp 元数据。
 * @param lines 输出行数组
 * @param entries 分支正序 entry 列表
 */
function renderEntriesBody(lines: string[], entries: readonly SessionEntry[]): void {
	for (const entry of entries) {
		lines.push(
			`## Entry ${entry.id} · ${entry.kind}`,
			'',
			`Parent: ${entry.parentId ?? 'root'}`,
			`Timestamp: ${entry.timestamp}`,
			'',
		);
		renderEntryBody(lines, entry);
		lines.push('');
	}
}

/**
 * 线程转录头（标题 + id/created/updated 三行元数据）。
 * @param thread 线程条目
 * @returns 头部行数组
 */
function threadHeaderLines(thread: IdeHistoryThread): string[] {
	return [
		`# ${thread.title}`,
		'',
		`- id: ${thread.id}`,
		`- created: ${new Date(thread.createdAt).toISOString()}`,
		`- updated: ${new Date(thread.updatedAt).toISOString()}`,
		'',
	];
}

/**
 * 未知线程的占位线程条目（磁盘/上下文命中但内存索引无记录时给标题兜底）。
 * @param threadId 线程 id
 * @returns 线程条目
 */
function synthesizedThread(threadId: string): IdeHistoryThread {
	return { id: threadId, title: threadId, createdAt: 0, updatedAt: 0 };
}

/**
 * 渲染单线程富转录（entry 级；分支正序，含压缩边界与结构化块）。
 * @param thread 线程条目
 * @param entries 会话 entry 列表（全量，内部按活动分支投影）
 * @returns 转录 markdown
 */
function renderTranscriptFromEntries(thread: IdeHistoryThread, entries: readonly SessionEntry[]): string {
	const lines = threadHeaderLines(thread);
	renderEntriesBody(lines, buildBranch(entries));
	return `${lines.join('\n').trim()}\n`;
}

/**
 * 渲染单线程转录（消息级；provider 仅给消息形状时无 Entry 元数据，退化为角色级标题）。
 * @param thread 线程条目
 * @param messages 消息列表
 * @returns 转录 markdown
 */
function renderTranscriptFromMessages(thread: IdeHistoryThread, messages: readonly IdeHistoryMessage[]): string {
	const lines = threadHeaderLines(thread);
	for (const message of messages) {
		const status = message.status ? `（${message.status}）` : '';
		lines.push(`## ${message.role}${status}`, '');
		renderMessageBody(lines, message);
		lines.push('');
	}
	return `${lines.join('\n').trim()}\n`;
}

/**
 * 渲染当前分支全量转录（Entry 级：压缩前原文与压缩边界按分支顺序内联，不折叠）。
 * @param threadId 线程 id
 * @param branch 分支 entry 列表
 * @returns 转录 markdown
 */
export function formatCurrentBranchFullHistory(threadId: string, branch: readonly SessionEntry[]): string {
	const lines = ['# 当前分支全量（history://current/full）', '', `- thread: ${threadId}`, ''];
	renderEntriesBody(lines, buildBranch(branch));
	return `${lines.join('\n').trim()}\n`;
}

/**
 * 渲染当前分支折叠转录（压缩区间折叠为摘要卡，模型上下文口径）。
 * @param threadId 线程 id
 * @param branch 分支 entry 列表
 * @returns 转录 markdown
 */
export function formatCurrentBranchCompactedHistory(threadId: string, branch: readonly SessionEntry[]): string {
	const lines = ['# 当前分支折叠视图（history://current/compacted）', '', `- thread: ${threadId}`, ''];
	for (const item of deriveCurrentView(branch).items) {
		const meta = item.message.meta as { compaction?: unknown } | undefined;
		const mark = meta?.compaction ? '（压缩摘要）' : '';
		lines.push(`## ${item.message.role}${mark}`, '');
		renderMessageBody(lines, item.message);
		lines.push('');
	}
	return `${lines.join('\n').trim()}\n`;
}

/** 会话转录条目（provider 供给的线程元数据；id/时间戳恒备，其余供索引列与运行中占位） */
export interface IdeHistoryThread {
	/** 线程 id */
	id: string;
	/** 线程标题 */
	title: string;
	/** 创建时间戳 */
	createdAt: number;
	/** 更新时间戳 */
	updatedAt: number;
	/** 状态（running/idle/…；索引 status 列与运行中无转录占位数据源） */
	status?: string;
	/** 种类（main/sub/…；索引 kind 列） */
	kind?: string;
	/** 父线程 id（索引 parent 列） */
	parentId?: string;
}

/** 会话消息条目（provider 供给的消息投影形状，含富渲染可选字段） */
export interface IdeHistoryMessage {
	/** 角色（user/assistant/tool/system） */
	role: string;
	/** 正文文本 */
	content: string;
	/** 状态标注（failed/aborted 等） */
	status?: string;
	/** 结构化内容块（富转录数据源，缺省时按正文回退） */
	blocks?: readonly MessageContentBlock[];
	/** 思考纯文本（旧记录缺 blocks 时的思考兜底） */
	thinking?: string;
	/** 旁注元数据（压缩卡等） */
	meta?: unknown;
}

/** 历史记录提供方缝（chatRpc 适配器实现） */
export interface HistoryRecordProvider {
	/** 全部线程列表（按更新时间倒序由提供方负责） */
	listThreads(): IdeHistoryThread[];
	/** 读取单线程消息；线程不存在返回 undefined */
	getMessages(threadId: string): IdeHistoryMessage[] | undefined;
	/** 当前焦点线程 id（无则 undefined） */
	getCurrentThreadId?(): string | undefined;
	/** 单线程磁盘 JSONL 会话文件路径（磁盘回退/locate 数据源） */
	getSessionFile?(threadId: string): string | undefined;
	/**
	 * 单线程富转录 entry（分支正序，供 Entry/Parent/Timestamp 级渲染）。
	 * 无 entries 缓存时返回 undefined（回落消息投影）；允许同步或异步实现。
	 */
	getTranscriptEntries?(
		threadId: string,
	): Promise<readonly SessionEntry[] | undefined> | readonly SessionEntry[] | undefined;
	/**
	 * 是否允许从磁盘转录扫描/读取该线程（子代理收窄边界用）。
	 * 缺省允许；返回 false 时索引与磁盘兜底都不得暴露该 id。
	 */
	allowsDiskThread?(threadId: string): boolean;
}

/**
 * 将历史提供方收窄到单一会话（子代理边界）：
 * 索引只暴露目标线程，单线程读取/磁盘定位仅对目标线程生效，其他 id 一律视为不存在。
 * @param provider 原始历史提供方
 * @param threadId 允许访问的线程 id（通常是子代理所属父线程）
 * @returns 收窄后的提供方
 */
export function scopeHistoryProviderToThread(
	provider: HistoryRecordProvider,
	threadId: string,
): HistoryRecordProvider & { getCurrentThreadId: () => string | undefined } {
	const allowedId = threadId.trim();
	if (!allowedId) {
		return {
			listThreads: () => [],
			getMessages: () => undefined,
			getCurrentThreadId: () => undefined,
			allowsDiskThread: () => false,
			...(provider.getSessionFile ? { getSessionFile: () => undefined } : {}),
			...(provider.getTranscriptEntries ? { getTranscriptEntries: () => undefined } : {}),
		};
	}
	return {
		listThreads: () => provider.listThreads().filter((thread) => thread.id === allowedId),
		getMessages: (id) => (id === allowedId ? provider.getMessages(id) : undefined),
		getCurrentThreadId: () => allowedId,
		allowsDiskThread: (id) => id === allowedId,
		...(provider.getSessionFile
			? { getSessionFile: (id) => (id === allowedId ? provider.getSessionFile?.(id) : undefined) }
			: {}),
		...(provider.getTranscriptEntries
			? {
					getTranscriptEntries: (id) =>
						id === allowedId ? provider.getTranscriptEntries?.(id) : undefined,
				}
			: {}),
	};
}

/** 进程级提供方（装配侧注入） */
let historyProvider: HistoryRecordProvider | undefined;

/**
 * 注入历史记录提供方。
 * @param provider 提供方实现
 */
export function setHistoryRecordProvider(provider: HistoryRecordProvider | undefined): void {
	historyProvider = provider;
}

/** complete 磁盘候选复用窗（每次键入触发递归扫描，短窗替代重复扫描） */
const COMPLETION_CACHE_TTL_MS = 2000;
/** complete 磁盘候选缓存容量（超限淘汰最早写入键） */
const COMPLETION_CACHE_MAX = 8;
/** complete 磁盘候选缓存（键=调用工件目录 + 登记目录指纹 + 受限扫描标记） */
const completionDiskCache = new Map<string, { at: number; ids: string[] }>();

// info 只读聚焦会话的源目录（存在即按受限作用域收口磁盘扫描）
function seanceSourceDir(context?: ResolveContext): string | undefined {
	return context?.seanceSourceArtifactsDir;
}

/**
 * 读取 complete 磁盘转录 id 候选（同键 2 秒内复用；扫描失败不缓存）。
 * @param preferredDir 调用工件目录
 * @param onlyPreferred true 时仅扫该目录（受限作用域，不追加注册表目录）
 * @returns 磁盘转录 id 列表
 */
async function diskIdsForCompletion(preferredDir?: string, onlyPreferred = false): Promise<string[]> {
	const key = `${preferredDir ?? ''}\0${onlyPreferred ? '1' : '0'}\0${artifactsDirsFromRegistry().join('\0')}`;
	const cached = completionDiskCache.get(key);
	if (cached && Date.now() - cached.at < COMPLETION_CACHE_TTL_MS) {
		return cached.ids;
	}
	completionDiskCache.delete(key);
	const files = await sessionFilesFromDisk(preferredDir, onlyPreferred ? { onlyPreferred: true } : undefined);
	const ids = [...files.keys()];
	if (completionDiskCache.size >= COMPLETION_CACHE_MAX) {
		// info 超容量淘汰最早写入的键（Map 插入序即写入序）
		const oldest = completionDiskCache.keys().next().value;
		if (oldest !== undefined) {
			completionDiskCache.delete(oldest);
		}
	}
	completionDiskCache.set(key, { at: Date.now(), ids });
	return ids;
}

/**
 * 清空 complete 磁盘候选缓存（测试与登记目录变更用）。
 */
export function resetHistoryCompletionCacheForTests(): void {
	completionDiskCache.clear();
}

// info 取调用会话线程 id（磁盘兜底扫描的 preferredDir 来源）
function callerThreadId(context?: ResolveContext): string {
	return context?.session?.threadId ?? context?.sessionId ?? '';
}

// info 调用会话的工件目录锚点：只读聚焦会话钉住源目录（仅源目录可见），
// 其余会话取自身工件目录；无线程时 undefined，退注册表全量目录
function preferredArtifactsDir(context?: ResolveContext): string | undefined {
	const seanceDir = seanceSourceDir(context);
	if (seanceDir) return seanceDir;
	const threadId = callerThreadId(context);
	return threadId ? resolveThreadArtifactsDir(threadId) : undefined;
}

// info 磁盘兜底扫描是否受限（只读聚焦会话：仅源目录，不枚举注册表全目录）
function diskScanRestricted(context?: ResolveContext): boolean {
	return seanceSourceDir(context) !== undefined;
}

// info 磁盘转录 id → 文件路径（大小写不敏感命中，精确 id 优先；受限作用域仅扫源目录）
async function findDiskTranscript(
	preferredDir: string | undefined,
	id: string,
	restricted = false,
): Promise<{ id: string; path: string } | undefined> {
	try {
		const files = await sessionFilesFromDisk(preferredDir, restricted ? { onlyPreferred: true } : undefined);
		const lower = id.toLowerCase();
		let fallback: { id: string; path: string } | undefined;
		for (const [candidateId, filePath] of files) {
			if (candidateId === id) {
				return { id: candidateId, path: filePath };
			}
			if (candidateId.toLowerCase() === lower && !fallback) {
				fallback = { id: candidateId, path: filePath };
			}
		}
		return fallback;
	} catch {
		// info 磁盘不可读：无磁盘兜底
		return undefined;
	}
}

/**
 * 读取磁盘 JSONL 会话的分支正序 entry（流式分帧 + 坏行容忍）。
 * @param file 会话文件路径
 * @returns entry 列表（不可读返回空数组）
 */
async function readDiskEntries(file: string): Promise<SessionEntry[]> {
	const entries: SessionEntry[] = [];
	try {
		await visitEntriesFromFileStream(file, (entry) => entries.push(entry));
	} catch {
		// info 文件不可读：按无转录处理（由调用方走后续兜底）
		return [];
	}
	return entries;
}

// info 渲染磁盘 markdown 转录（子代理产物本身即 markdown，原文呈现并标注来源）
function renderDiskTranscript(id: string, content: string): string {
	return `# ${id}\n\n- source: 磁盘转录（该 agent 会话已不在内存）\n\n${content}\n`;
}

/**
 * 渲染运行中无转录占位（已登记但转录尚未落盘：worker 存活，转录未写）。
 * @param thread 线程条目
 * @returns 占位 markdown
 */
function renderNoTranscriptYet(thread: IdeHistoryThread): string {
	return [
		`# ${thread.id} (${thread.status ?? 'running'})`,
		'',
		'No transcript has been written yet.',
		`Started ${formatAgo(thread.createdAt)}.`,
		'',
	].join('\n');
}

/**
 * 构造线程补全候选描述（status · kind · parent；字段缺省退会话标题防空描述）。
 * @param thread 线程条目
 * @returns 描述文本
 */
function threadCompletionDescription(thread: IdeHistoryThread): string {
	const parts: string[] = [];
	if (thread.status) {
		parts.push(thread.status);
	}
	if (thread.kind) {
		parts.push(thread.kind);
	}
	if (thread.parentId) {
		parts.push(`parent ${thread.parentId}`);
	}
	return parts.length > 0 ? parts.join(' · ') : thread.title;
}

/**
 * 渲染会话索引（内存线程 + 磁盘转录合并；id/status/kind/parent/最近活动五列）。
 * @param threads 内存线程（按更新时间倒序由提供方负责）
 * @param currentId 当前线程 id
 * @param diskIds 磁盘转录 id 列表
 * @returns 索引 markdown
 */
function renderIndexTable(
	threads: readonly IdeHistoryThread[],
	currentId: string | undefined,
	diskIds: readonly string[],
): string {
	const lines = ['# 会话历史索引', ''];
	if (threads.length === 0 && diskIds.length === 0) {
		lines.push('（暂无会话）');
		return `${lines.join('\n')}\n`;
	}
	lines.push('| id | status | kind | parent | last activity |', '|---|---|---|---|---|');
	const knownIds = new Set(threads.map((thread) => thread.id.toLowerCase()));
	for (const thread of threads) {
		const currentMark = thread.id === currentId ? '（当前）' : '';
		lines.push(
			`| history://${thread.id} — ${thread.title}${currentMark} | ${thread.status ?? '—'} | ${thread.kind ?? '—'} | ${thread.parentId ?? '—'} | ${formatAgo(thread.updatedAt)} |`,
		);
	}
	for (const id of diskIds) {
		if (knownIds.has(id.toLowerCase())) {
			continue;
		}
		lines.push(`| history://${id} — ${id}（磁盘转录） | 磁盘转录 | — | — | — |`);
	}
	lines.push('', '使用 `read history://<id>` 读取单会话转录。');
	return `${lines.join('\n')}\n`;
}

/**
 * 构造 markdown 资源（字节大小 + 来源说明 + 源文件路径；不可变性由 SchemeSpec 兜底）。
 * @param href 规范 URL
 * @param content 内容
 * @param notes 来源说明（可缺省）
 * @param sourcePath 本地源文件路径（可缺省）
 * @returns 资源
 */
function markdownResource(href: string, content: string, notes?: string[], sourcePath?: string): InternalResource {
	return {
		url: href,
		content,
		contentType: 'text/markdown',
		size: Buffer.byteLength(content, 'utf-8'),
		...(notes && notes.length > 0 ? { notes } : {}),
		...(sourcePath ? { sourcePath } : {}),
	};
}

/**
 * history:// 协议 handler。
 */
export class IdeHistoryUrlHandler implements ProtocolHandler {
	readonly scheme = 'history';
	readonly spec: SchemeSpec = {
		backing: 'virtual',
		selectors: 'lines',
		// info 转录按 URL 重读内容可变（会话持续增长）；有本地会话文件可定位故声明 linkable
		immutable: false,
		linkable: true,
	};

	/** 文档面：恒广告（会话历史恒存在） */
	promptDoc(): string | undefined {
		return HISTORY_PROMPT_DOC;
	}

	/**
	 * 解析历史资源。索引列出全部线程；单线程输出富转录 markdown。
	 * @param url 已解析 URL
	 * @param context 调用上下文（当前分支读取器与实验开关数据源）
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const rawHref = url.rawHref ?? url.href;
		// info 当前分支路由（full/compacted）：先校验非法入口，再走实验门禁与分支渲染
		const currentRoute = currentViewRoute(rawHref);
		if (currentRoute) {
			if (!context?.experimentalContextManagement) {
				throw new Error('history://current/* 需开启实验性上下文管理（experimentalContextManagement）。');
			}
			const currentId = callerThreadId(context);
			const branch = currentId ? context.getSessionBranch?.(currentId) : undefined;
			if (!branch) {
				throw new Error('history://current/* 无法解析当前会话分支。');
			}
			const entries = branch as unknown as SessionEntry[];
			const content =
				currentRoute === 'full'
					? formatCurrentBranchFullHistory(currentId, entries)
					: formatCurrentBranchCompactedHistory(currentId, entries);
			const note =
				currentRoute === 'full'
					? 'Source: caller-bound live session branch (full, uncompacted)'
					: 'Source: caller-bound live session branch (compacted)';
			return markdownResource(url.href, content, [note]);
		}
		if (!historyProvider) {
			throw new Error('history:// 历史记录提供方未注入（装配侧未接线）。');
		}
		const preferredDir = preferredArtifactsDir(context);
		const threadId = url.rawHost || url.hostname;
		// info 裸 history://：线程索引（内存快照 + 磁盘转录跨会话合并，实时扫描不做缓存）
		if (!threadId) {
			const threads = historyProvider.listThreads();
			const currentId = historyProvider.getCurrentThreadId?.();
			let diskIds: string[] = [];
			try {
				diskIds = [
					...(await sessionFilesFromDisk(
						preferredDir,
						diskScanRestricted(context) ? { onlyPreferred: true } : undefined,
					)).keys(),
				].filter((id) => historyProvider?.allowsDiskThread?.(id) ?? true);
			} catch {
				// info 磁盘不可读：仅内存索引
				diskIds = [];
			}
			return markdownResource(url.href, renderIndexTable(threads, currentId, diskIds));
		}
		// info 线程 id 大小写不敏感查找（id 人工输入，命中后按命中 id 继续取数）
		const threads = historyProvider.listThreads();
		const thread = threads.find((candidate) => candidate.id.toLowerCase() === threadId.toLowerCase());
		const resolvedId = thread?.id ?? threadId;
		// info 子代理收窄：非所属线程不得经磁盘兜底读取
		if (historyProvider.allowsDiskThread && !historyProvider.allowsDiskThread(resolvedId)) {
			throw new Error(`History thread ${resolvedId} is outside this sub-agent scope.`);
		}
		// info 富转录数据源①：provider 会话分支 entry（结构化块与压缩边界）
		const providerEntries = await historyProvider.getTranscriptEntries?.(resolvedId);
		const contextEntries = context?.getSessionBranch?.(resolvedId);
		const entries =
			providerEntries && providerEntries.length > 0
				? providerEntries
				: contextEntries && contextEntries.length > 0
					? (contextEntries as unknown as SessionEntry[])
					: undefined;
		if (entries) {
			return markdownResource(
				url.href,
				renderTranscriptFromEntries(thread ?? synthesizedThread(resolvedId), entries),
				['Source: session transcript (entries)'],
			);
		}
		// info 富转录数据源②：provider 消息投影（结构化块富渲染，无 Entry 元数据）
		const messages = historyProvider.getMessages(resolvedId);
		if (messages) {
			return markdownResource(
				url.href,
				renderTranscriptFromMessages(thread ?? synthesizedThread(resolvedId), messages),
				['Source: session snapshot (messages)'],
			);
		}
		// info 富转录数据源③：会话 JSONL（权威磁盘源，同样走格式化 markdown 而非原文倾倒）
		if (thread) {
			const sessionFile = historyProvider.getSessionFile?.(resolvedId);
			if (sessionFile) {
				const diskEntries = await readDiskEntries(sessionFile);
				if (diskEntries.length > 0) {
					return markdownResource(
						url.href,
						renderTranscriptFromEntries(thread, diskEntries),
						['Source: session file (read-only)'],
						sessionFile,
					);
				}
			}
		}
		// info 富转录数据源④：磁盘转录兜底（.jsonl 格式化渲染 / .md 产物原文呈现）
		const disk = await findDiskTranscript(preferredDir, resolvedId, diskScanRestricted(context));
		if (disk) {
			if (disk.path.endsWith('.jsonl')) {
				const diskEntries = await readDiskEntries(disk.path);
				if (diskEntries.length > 0) {
					return markdownResource(
						url.href,
						renderTranscriptFromEntries(thread ?? synthesizedThread(resolvedId), diskEntries),
						[`Source: session file (read-only, unregistered): ${disk.path}`],
						disk.path,
					);
				}
			}
			const diskContent = renderDiskTranscript(disk.id, await fs.readFile(disk.path, 'utf-8'));
			return markdownResource(url.href, diskContent, [`Source: on-disk transcript: ${disk.path}`], disk.path);
		}
		// info 运行中但转录尚未落盘：给起始时间占位而非报错
		if (thread && thread.status === 'running') {
			return markdownResource(url.href, renderNoTranscriptYet(thread), [
				'Source: session snapshot (no transcript yet)',
			]);
		}
		// info 已知线程但无任何转录：会话已不在内存且未保留会话文件
		if (thread) {
			throw new Error(
				`History thread ${thread.id} has no transcript: 会话已不在内存且未保留转录文件。可用线程见 history:// 索引。`,
			);
		}
		// info 未知线程：列已知线程 id 并给索引导航（大小写/拼写偏差可自索引核对）
		const knownIds = threads.map((candidate) => candidate.id);
		throw new Error(
			`Unknown history thread: ${threadId}\nKnown threads: ${knownIds.length > 0 ? knownIds.join(', ') : 'none'}\nList all with history://`,
		);
	}

	/**
	 * 定位单线程本地后备文件（会话文件 → 磁盘转录；索引/当前分支返回 null）。
	 * @param url 已解析 URL
	 * @param context 调用上下文
	 * @returns 路径或 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext): Promise<string | null> {
		const rawHref = url.rawHref ?? url.href;
		// info 当前分支视图无本地承载文件（非法 current 路由同样在此报错）
		if (currentViewRoute(rawHref)) {
			return null;
		}
		const threadId = url.rawHost || url.hostname;
		if (!threadId) {
			return null;
		}
		// info 会话文件优先（大小写不敏感命中线程后取其会话文件）
		const provider = historyProvider;
		const thread = provider
			? provider.listThreads().find((candidate) => candidate.id.toLowerCase() === threadId.toLowerCase())
			: undefined;
		const sessionFile = provider?.getSessionFile?.(thread?.id ?? threadId);
		if (sessionFile) {
			return sessionFile;
		}
		// info 内存快照有消息但无会话文件：内容自内存渲染，定位返 null 防指向过期磁盘产物
		if (thread && provider?.getMessages?.(thread.id)) {
			return null;
		}
		if (provider?.allowsDiskThread && !provider.allowsDiskThread(threadId)) {
			return null;
		}
		const disk = await findDiskTranscript(preferredArtifactsDir(context), threadId, diskScanRestricted(context));
		return disk?.path ?? null;
	}

	/**
	 * 线程 id 补全候选（磁盘候选 2 秒复用，描述带 status · kind · parent）。
	 * @param _query 未用查询
	 * @param context 调用上下文（磁盘扫描目录数据源）
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<Array<{ value: string; description?: string }>> {
		if (!historyProvider) return [];
		const options = historyProvider.listThreads().map((thread) => ({
			value: thread.id,
			description: threadCompletionDescription(thread),
		}));
		const known = new Set(options.map((option) => option.value.toLowerCase()));
		try {
			for (const id of (await diskIdsForCompletion(
				preferredArtifactsDir(context),
				diskScanRestricted(context),
			)).filter((candidate) => historyProvider?.allowsDiskThread?.(candidate) ?? true)) {
				if (!known.has(id.toLowerCase())) {
					known.add(id.toLowerCase());
					options.push({ value: id, description: '磁盘转录' });
				}
			}
		} catch {
			// info 磁盘不可读：仅内存候选
		}
		return options;
	}
}
