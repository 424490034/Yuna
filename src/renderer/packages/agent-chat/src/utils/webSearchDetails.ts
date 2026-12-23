/**
 * web_search 工具结果解析（纯函数）。
 *
 * 只读取工具结果中真实存在的字段，缺失即不产出，禁止补造任何数据。
 * 兼容三种来源形态：结构化 details 信封、直接响应对象、当前内置工具的结果数组。
 */

/** 单个来源的真实字段 */
export interface WebSearchSource {
	/** 来源标题 */
	title?: string;
	/** 来源链接 */
	url?: string;
	/** 来源摘要 */
	snippet?: string;
	/** 发布时间（ISO 字符串或相对文案） */
	publishedDate?: string;
	/** 距今秒数（有权威值时优先展示） */
	ageSeconds?: number;
}

/** 搜索用量真实字段 */
export interface WebSearchUsage {
	/** 输入 token */
	inputTokens?: number;
	/** 输出 token */
	outputTokens?: number;
	/** 总 token */
	totalTokens?: number;
	/** 搜索请求次数 */
	searchRequests?: number;
}

/** 归一化后的网页搜索详情 */
export interface WebSearchDetails {
	/** 搜索服务提供方 */
	provider?: string;
	/** 使用的模型 */
	model?: string;
	/** 鉴权方式 */
	authMode?: string;
	/** 合成的答案文本 */
	answer?: string;
	/** 来源列表（缺失为空数组） */
	sources: WebSearchSource[];
	/** 用量信息 */
	usage?: WebSearchUsage;
	/** 搜索错误文本 */
	error?: string;
}

/** 用量字段的有序枚举 */
export type WebSearchUsageField = 'input' | 'output' | 'total' | 'search';

/** 单个用量展示项 */
export interface WebSearchUsageItem {
	/** 字段名 */
	field: WebSearchUsageField;
	/** 字段数值 */
	value: number;
}

/** 网页搜索工具名集合（含命名空间与驼峰变体） */
const WEB_SEARCH_TOOL_NAMES: ReadonlySet<string> = new Set([
	'web__search',
	'web_search',
	'websearch',
	'webSearch',
	'WebSearch',
]);

/** 判定是否为网页搜索工具（按模型原始下发名匹配） */
export function isWebSearchToolName(name: string): boolean {
	return WEB_SEARCH_TOOL_NAMES.has(name);
}

/** 读取普通对象记录（数组/基础类型返回 undefined） */
function asRecord(value: unknown): Record<string, unknown> | undefined {
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		return value as Record<string, unknown>;
	}
	return undefined;
}

/** 读取非空字符串（去首尾空白，空串返回 undefined） */
function readString(value: unknown): string | undefined {
	if (typeof value !== 'string') {
		return undefined;
	}
	const trimmed = value.trim();
	return trimmed ? trimmed : undefined;
}

/** 读取有限数值（其他类型返回 undefined） */
function readNumber(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 宽松解析 JSON 文本（解析失败返回 undefined） */
function parseJsonText(text: string): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return undefined;
	}
}

/** 归一化单个来源：至少需要标题或链接，否则丢弃 */
function normalizeSource(item: unknown): WebSearchSource | null {
	const record = asRecord(item);
	if (!record) {
		return null;
	}
	const title = readString(record.title);
	const url = readString(record.url);
	if (!title && !url) {
		return null;
	}
	const snippet =
		readString(record.snippet) ?? readString(record.content) ?? readString(record.excerpt);
	const publishedDate = readString(record.publishedDate);
	const ageSeconds = readNumber(record.ageSeconds);
	return {
		...(title ? { title } : {}),
		...(url ? { url } : {}),
		...(snippet ? { snippet } : {}),
		...(publishedDate ? { publishedDate } : {}),
		...(ageSeconds !== undefined ? { ageSeconds } : {}),
	};
}

/** 归一化来源数组（跳过无法展示的条目） */
function normalizeSources(value: unknown): WebSearchSource[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const out: WebSearchSource[] = [];
	for (const item of value) {
		const source = normalizeSource(item);
		if (source) {
			out.push(source);
		}
	}
	return out;
}

/** 归一化用量信息：无有效字段返回 undefined */
function normalizeUsage(value: unknown): WebSearchUsage | undefined {
	const record = asRecord(value);
	if (!record) {
		return undefined;
	}
	const inputTokens = readNumber(record.inputTokens);
	const outputTokens = readNumber(record.outputTokens);
	const totalTokens = readNumber(record.totalTokens);
	const searchRequests = readNumber(record.searchRequests);
	const usage: WebSearchUsage = {
		...(inputTokens !== undefined ? { inputTokens } : {}),
		...(outputTokens !== undefined ? { outputTokens } : {}),
		...(totalTokens !== undefined ? { totalTokens } : {}),
		...(searchRequests !== undefined ? { searchRequests } : {}),
	};
	return Object.keys(usage).length > 0 ? usage : undefined;
}

/** 判定记录是否具备响应特征字段 */
function looksLikeResponse(record: Record<string, unknown>): boolean {
	return (
		'provider' in record ||
		'model' in record ||
		'answer' in record ||
		'sources' in record ||
		'results' in record ||
		'usage' in record ||
		'error' in record
	);
}

/** 归一化响应对象：无任何可展示字段返回 null */
function normalizeResponse(
	record: Record<string, unknown>,
	fallbackError?: string
): WebSearchDetails | null {
	const sources = normalizeSources(record.sources ?? record.results);
	const usage = normalizeUsage(record.usage);
	const provider = readString(record.provider);
	const model = readString(record.model);
	const authMode = readString(record.authMode);
	const answer = readString(record.answer);
	const error = readString(record.error) ?? fallbackError;
	const hasContent = Boolean(
		provider || model || answer || usage || error || sources.length > 0
	);
	if (!hasContent) {
		return null;
	}
	return {
		...(provider ? { provider } : {}),
		...(model ? { model } : {}),
		...(authMode ? { authMode } : {}),
		...(answer ? { answer } : {}),
		sources,
		...(usage ? { usage } : {}),
		...(error ? { error } : {}),
	};
}

/**
 * 解析网页搜索工具结果文本。
 * 支持 details 信封（{ details: { response } }）、直接响应对象、以及结果数组形态。
 * 无法解析或没有任何真实字段时返回 null，由调用方回退通用卡。
 * @param resultText 工具结果原文
 */
export function parseWebSearchToolResult(resultText: string | undefined): WebSearchDetails | null {
	const text = typeof resultText === 'string' ? resultText.trim() : '';
	if (!text || (text[0] !== '{' && text[0] !== '[')) {
		return null;
	}
	const parsed = parseJsonText(text);
	const root = asRecord(parsed);
	if (!root) {
		return null;
	}
	const details = asRecord(root.details) ?? root;
	const response = asRecord(details.response) ?? (looksLikeResponse(details) ? details : undefined);
	if (!response) {
		return null;
	}
	const fallbackError = readString(details.error) ?? readString(root.error);
	return normalizeResponse(response, fallbackError);
}
