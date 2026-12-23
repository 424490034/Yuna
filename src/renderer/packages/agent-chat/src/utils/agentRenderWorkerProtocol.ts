/**
 * 渲染 worker 协议：Markdown 大代码块 Shiki 高亮与超大 unified diff 解析的跨线程消息定义。
 *
 * 约束：所有消息必须是可结构化克隆的纯数据，禁止携带函数 / DOM / class 实例；
 * 协议校验函数只接受 unknown，避免任何隐式 any。
 */
import type { UnifiedDiffLineKind } from './unifiedDiffLines';
import type { EffectiveColorScheme } from './colorMode';

/** 高亮任务：整段代码文本交由 worker 做 Shiki 高亮 */
export type AgentRenderHighlightTask = {
	kind: 'highlight';
	text: string;
	lang: string;
	colorScheme: EffectiveColorScheme;
};

/** diff 任务：整段 unified diff 交由 worker 拆分并分类 */
export type AgentRenderDiffTask = {
	kind: 'diff';
	diff: string;
};

/** worker 可执行任务联合 */
export type AgentRenderTask = AgentRenderHighlightTask | AgentRenderDiffTask;

/** diff 解析结果：与 diff.split('\n') 等长的行与分类 */
export type AgentRenderDiffResult = {
	kind: 'diff';
	lines: string[];
	kinds: UnifiedDiffLineKind[];
	/** 输入超过上限被截断时为 true */
	truncated: boolean;
};

/** 高亮结果：整段代码的 inline HTML；degraded 为 true 时调用方保持纯文本渲染 */
export type AgentRenderHighlightResult = {
	kind: 'highlight';
	html: string;
	lang: string;
	degraded: boolean;
};

/** worker 结果联合 */
export type AgentRenderResult = AgentRenderDiffResult | AgentRenderHighlightResult;

/** 主线程发往 worker 的请求包络 */
export type AgentRenderWorkerRequest = {
	id: number;
	task: AgentRenderTask;
};

/** worker 成功响应 */
export type AgentRenderWorkerSuccess = {
	id: number;
	ok: true;
	result: AgentRenderResult;
};

/** worker 失败响应 */
export type AgentRenderWorkerFailure = {
	id: number;
	ok: false;
	error: string;
};

/** worker 响应联合 */
export type AgentRenderWorkerResponse = AgentRenderWorkerSuccess | AgentRenderWorkerFailure;

/** 单个高亮任务的字符上限：超过后降级为纯文本，避免 worker 长时间占用 */
export const AGENT_RENDER_MAX_HIGHLIGHT_CHARS = 200_000;

/** 单个高亮任务的行数上限 */
export const AGENT_RENDER_MAX_HIGHLIGHT_LINES = 4_000;

/** 单行字符上限：超长单行（压缩产物）不做语法高亮 */
export const AGENT_RENDER_MAX_HIGHLIGHT_LINE_CHARS = 4_000;

/** diff 任务的字符上限，超过后截断解析，防止极端输入拖垮 worker 内存 */
export const AGENT_RENDER_MAX_DIFF_CHARS = 64 * 1024 * 1024;

/** diff 内已知的行分类集合，用于响应校验 */
const DIFF_LINE_KINDS: readonly UnifiedDiffLineKind[] = [
	'meta',
	'hunk',
	'add',
	'del',
	'context',
	'skip',
];

/** 读取对象记录视图，非对象返回 null */
function asRecord(value: unknown): Record<string, unknown> | null {
	return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** 判定字符串数组 */
function isStringArray(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** 判定 diff 行分类数组 */
function isDiffLineKindArray(value: unknown): value is UnifiedDiffLineKind[] {
	return (
		Array.isArray(value) &&
		value.every(
			(item) =>
				typeof item === 'string' &&
				DIFF_LINE_KINDS.includes(item as UnifiedDiffLineKind)
		)
	);
}

/** 判定 diff 任务 */
function isDiffTask(record: Record<string, unknown>): boolean {
	return typeof record.diff === 'string';
}

/** 判定高亮任务 */
function isHighlightTask(record: Record<string, unknown>): boolean {
	return (
		typeof record.text === 'string' &&
		typeof record.lang === 'string' &&
		(record.colorScheme === 'light' || record.colorScheme === 'dark')
	);
}

/** 判定任务联合 */
function isAgentRenderTask(value: unknown): value is AgentRenderTask {
	const record = asRecord(value);
	if (!record) return false;
	if (record.kind === 'diff') return isDiffTask(record);
	if (record.kind === 'highlight') return isHighlightTask(record);
	return false;
}

/** 校验主线程请求（worker 入口使用） */
export function isAgentRenderWorkerRequest(value: unknown): value is AgentRenderWorkerRequest {
	const record = asRecord(value);
	if (!record) return false;
	if (typeof record.id !== 'number' || !Number.isFinite(record.id)) return false;
	return isAgentRenderTask(record.task);
}

/** 判定 diff 结果 */
function isDiffResult(record: Record<string, unknown>): boolean {
	return (
		record.kind === 'diff' &&
		isStringArray(record.lines) &&
		isDiffLineKindArray(record.kinds) &&
		record.lines.length === record.kinds.length &&
		typeof record.truncated === 'boolean'
	);
}

/** 判定高亮结果 */
function isHighlightResult(record: Record<string, unknown>): boolean {
	return (
		record.kind === 'highlight' &&
		typeof record.html === 'string' &&
		typeof record.lang === 'string' &&
		typeof record.degraded === 'boolean'
	);
}

/** 判定结果联合 */
function isAgentRenderResult(value: unknown): value is AgentRenderResult {
	const record = asRecord(value);
	if (!record) return false;
	if (record.kind === 'diff') return isDiffResult(record);
	if (record.kind === 'highlight') return isHighlightResult(record);
	return false;
}

/** 校验 worker 响应（主线程使用） */
export function isAgentRenderWorkerResponse(value: unknown): value is AgentRenderWorkerResponse {
	const record = asRecord(value);
	if (!record) return false;
	if (typeof record.id !== 'number' || !Number.isFinite(record.id)) return false;
	if (record.ok === true) return isAgentRenderResult(record.result);
	if (record.ok === false) return typeof record.error === 'string';
	return false;
}

/** 统计文本行数，达到上限即提前返回，避免扫描超大文本 */
export function exceedsRenderLineLimits(text: string): boolean {
	let lineStart = 0;
	let lineCount = 1;
	for (let index = 0; index < text.length; index++) {
		if (text.charCodeAt(index) !== 10) continue;
		if (index - lineStart > AGENT_RENDER_MAX_HIGHLIGHT_LINE_CHARS) return true;
		lineStart = index + 1;
		lineCount += 1;
		if (lineCount > AGENT_RENDER_MAX_HIGHLIGHT_LINES) return true;
	}
	return text.length - lineStart > AGENT_RENDER_MAX_HIGHLIGHT_LINE_CHARS;
}

/** 按行边界截断超大 diff，并追加截断提示行 */
export function truncateDiffAtLine(text: string, maxChars: number): string {
	if (text.length <= maxChars) return text;
	const slice = text.slice(0, maxChars);
	const cut = slice.lastIndexOf('\n');
	const head = cut >= 0 ? slice.slice(0, cut) : slice;
	return `${head}\n… 已截断：diff 过大，仅显示前 ${maxChars} 字符`;
}
