/**
 * 渲染 worker 客户端：负责 worker 生命周期、请求去重、有界结果缓存、并发上限与主线程回退。
 *
 * 设计要点：
 * - diff 与高亮各用一个 worker 通道，避免高亮任务阻塞 diff 解析（互不队头阻塞）；
 * - 每个通道串行执行（并发上限 1），排队超上限立即失败并回退主线程；
 * - worker 不可用 / 超时 / 崩溃时回退主线程，主线程回退同样有输入上限保护 UI。
 */
import type { UnifiedDiffLineKind } from './unifiedDiffLines';
import { classifyUnifiedDiffLines } from './unifiedDiffLines';
import type { EffectiveColorScheme } from './colorMode';
import {
	AGENT_RENDER_MAX_HIGHLIGHT_CHARS,
	exceedsRenderLineLimits,
	truncateDiffAtLine,
	isAgentRenderWorkerResponse,
	type AgentRenderResult,
	type AgentRenderWorkerRequest,
	type AgentRenderTask,
} from './agentRenderWorkerProtocol';
import { BoundedLruCache, createSerialQueue, hashRenderKey, type SerialQueue } from './agentRenderCache';
import {
	ensureAgentFilePreviewLang,
	getAgentFilePreviewHighlighter,
	shikiTextToInlineHtml,
} from './agentFilePreviewShiki';

/** diff 解析结果 */
export type ParsedUnifiedDiff = {
	lines: string[];
	kinds: UnifiedDiffLineKind[];
	truncated: boolean;
};

/** 代码高亮结果；degraded 为 true 时调用方保持纯文本 */
export type HighlightedCode = {
	html: string;
	lang: string;
	degraded: boolean;
};

/** 高亮输入 */
export type HighlightCodeInput = {
	text: string;
	lang: string;
	colorScheme: EffectiveColorScheme;
};

/** 渲染任务种类 */
type RenderTaskKind = 'diff' | 'highlight';

/** worker 构造函数类型 */
type RenderWorkerFactory = new () => Worker;

/** 等待中的请求 */
type PendingRequest = {
	resolve: (value: AgentRenderResult) => void;
	reject: (error: Error) => void;
	timer: ReturnType<typeof setTimeout>;
};

/** 单通道状态：一个 worker、一个串行队列与等待表 */
type WorkerChannel = {
	worker: Worker | null;
	creating: Promise<Worker | null> | null;
	pending: Map<number, PendingRequest>;
	nextId: number;
	queue: SerialQueue;
};

/** worker 单请求超时（毫秒） */
const AGENT_RENDER_WORKER_TIMEOUT_MS = 15_000;

/** 每通道排队上限 */
const AGENT_RENDER_CHANNEL_QUEUE_MAX = 16;

/** diff 结果缓存容量 */
const DIFF_RESULT_CACHE_CAPACITY = 32;

/** diff 可缓存的输入字符上限，超大输入不缓存以控制内存 */
const DIFF_CACHE_MAX_INPUT_CHARS = 512 * 1024;

/** 高亮结果缓存容量 */
const HIGHLIGHT_RESULT_CACHE_CAPACITY = 32;

/** 高亮可缓存的输入字符上限 */
const HIGHLIGHT_CACHE_MAX_INPUT_CHARS = 256 * 1024;

/** 主线程回退的 diff 字符上限，超过则截断，避免回退本身卡住 UI */
const DIFF_FALLBACK_MAX_CHARS = 4 * 1024 * 1024;

/** 主线程回退的高亮字符上限，超过直接降级为纯文本 */
const HIGHLIGHT_FALLBACK_MAX_CHARS = 64 * 1024;

/** diff 通道 */
const diffChannel: WorkerChannel = {
	worker: null,
	creating: null,
	pending: new Map(),
	nextId: 1,
	queue: createSerialQueue(AGENT_RENDER_CHANNEL_QUEUE_MAX),
};

/** 高亮通道 */
const highlightChannel: WorkerChannel = {
	worker: null,
	creating: null,
	pending: new Map(),
	nextId: 1,
	queue: createSerialQueue(AGENT_RENDER_CHANNEL_QUEUE_MAX),
};

/** diff 结果缓存 */
const diffResultCache = new BoundedLruCache<ParsedUnifiedDiff>(DIFF_RESULT_CACHE_CAPACITY);

/** diff 在途请求去重（同输入共享结果） */
const diffInFlight = new Map<string, Promise<ParsedUnifiedDiff>>();

/** 高亮结果缓存 */
const highlightResultCache = new BoundedLruCache<HighlightedCode>(HIGHLIGHT_RESULT_CACHE_CAPACITY);

/** 高亮在途请求去重（同输入共享结果） */
const highlightInFlight = new Map<string, Promise<HighlightedCode>>();

/** 按种类取通道 */
function channelOf(kind: RenderTaskKind): WorkerChannel {
	return kind === 'diff' ? diffChannel : highlightChannel;
}

/** 处理 worker 响应：校验协议后按 id 归还结果 */
function handleWorkerResponse(channel: WorkerChannel, data: unknown): void {
	if (!isAgentRenderWorkerResponse(data)) return;
	const pending = channel.pending.get(data.id);
	if (!pending) return;
	channel.pending.delete(data.id);
	clearTimeout(pending.timer);
	if (data.ok) {
		pending.resolve(data.result);
	} else {
		pending.reject(new Error(data.error));
	}
}

/** 通道失败：拒绝所有等待请求并销毁 worker，下次请求重新创建 */
function failChannel(channel: WorkerChannel, error: Error): void {
	for (const pending of channel.pending.values()) {
		clearTimeout(pending.timer);
		pending.reject(error);
	}
	channel.pending.clear();
	if (channel.worker) {
		channel.worker.terminate();
	}
	channel.worker = null;
	channel.creating = null;
}

/** 懒创建通道 worker；环境不支持时返回 null 触发回退 */
async function ensureWorker(channel: WorkerChannel): Promise<Worker | null> {
	if (channel.worker) return channel.worker;
	if (channel.creating) return channel.creating;
	channel.creating = (async () => {
		if (typeof Worker === 'undefined') return null;
		try {
			const mod = (await import('./agentRenderWorker?worker')) as { default: RenderWorkerFactory };
			const worker = new mod.default();
			worker.onmessage = (event: MessageEvent<unknown>) => {
				handleWorkerResponse(channel, event.data);
			};
			worker.onerror = () => {
				failChannel(channel, new Error('渲染 worker 运行异常'));
			};
			worker.onmessageerror = () => {
				failChannel(channel, new Error('渲染 worker 消息无法序列化'));
			};
			channel.worker = worker;
			return worker;
		} catch {
			return null;
		} finally {
			channel.creating = null;
		}
	})();
	return channel.creating;
}

/** 投递单个任务到通道；无 worker 或排队满时抛错，由调用方回退 */
function postTask(kind: RenderTaskKind, task: AgentRenderTask): Promise<AgentRenderResult> {
	const channel = channelOf(kind);
	return channel.queue.run(async () => {
		const worker = await ensureWorker(channel);
		if (!worker) {
			throw new Error('渲染 worker 不可用');
		}
		return new Promise<AgentRenderResult>((resolve, reject) => {
			const id = channel.nextId++;
			const timer = setTimeout(() => {
				channel.pending.delete(id);
				reject(new Error('渲染 worker 超时'));
			}, AGENT_RENDER_WORKER_TIMEOUT_MS);
			channel.pending.set(id, { resolve, reject, timer });
			try {
				const message: AgentRenderWorkerRequest = { id, task };
				worker.postMessage(message);
			} catch (error) {
				clearTimeout(timer);
				channel.pending.delete(id);
				reject(error instanceof Error ? error : new Error(String(error)));
			}
		});
	});
}

/** 主线程兜底解析 diff：超大输入按行截断，避免回退路径卡住 UI */
function parseUnifiedDiffOnMain(diff: string): ParsedUnifiedDiff {
	const truncated = diff.length > DIFF_FALLBACK_MAX_CHARS;
	const text = truncated ? truncateDiffAtLine(diff, DIFF_FALLBACK_MAX_CHARS) : diff;
	const lines = text.split('\n');
	return { lines, kinds: classifyUnifiedDiffLines(lines), truncated };
}

/** 主线程兜底高亮：仅处理中等体积文本，超限直接降级 */
async function highlightOnMain(input: HighlightCodeInput, lang: string): Promise<HighlightedCode> {
	if (input.text.length > HIGHLIGHT_FALLBACK_MAX_CHARS || exceedsRenderLineLimits(input.text)) {
		return { html: '', lang, degraded: true };
	}
	try {
		const highlighter = await getAgentFilePreviewHighlighter();
		const resolvedLang = await ensureAgentFilePreviewLang(lang);
		return {
			html: shikiTextToInlineHtml(highlighter, input.text, resolvedLang, input.colorScheme),
			lang: resolvedLang,
			degraded: false,
		};
	} catch {
		return { html: '', lang, degraded: true };
	}
}

/** diff 执行体：worker 优先，失败回退主线程 */
async function executeDiffTask(diff: string, cacheable: boolean, key: string): Promise<ParsedUnifiedDiff> {
	try {
		const result = await postTask('diff', { kind: 'diff', diff });
		if (result.kind !== 'diff') {
			throw new Error('渲染 worker 返回类型不匹配');
		}
		const parsed: ParsedUnifiedDiff = {
			lines: result.lines,
			kinds: result.kinds,
			truncated: result.truncated,
		};
		if (cacheable) diffResultCache.set(key, parsed);
		return parsed;
	} catch {
		return parseUnifiedDiffOnMain(diff);
	}
}

/** 在共享 Promise 结束后清理在途表 */
function trackInFlight<T>(map: Map<string, Promise<T>>, key: string, task: Promise<T>): Promise<T> {
	map.set(key, task);
	void task.then(
		() => {
			map.delete(key);
		},
		() => {
			map.delete(key);
		}
	);
	return task;
}

/** 解析 unified diff：小输入可缓存、同输入共享在途结果，失败回退主线程 */
export function parseUnifiedDiffInWorker(diff: string): Promise<ParsedUnifiedDiff> {
	const cacheable = diff.length <= DIFF_CACHE_MAX_INPUT_CHARS;
	const key = cacheable ? hashRenderKey(['diff', diff]) : '';
	if (cacheable) {
		const cached = diffResultCache.get(key);
		if (cached) return Promise.resolve(cached);
		const inFlight = diffInFlight.get(key);
		if (inFlight) return inFlight;
	}
	const task = executeDiffTask(diff, cacheable, key);
	return cacheable ? trackInFlight(diffInFlight, key, task) : task;
}

/** 高亮执行体：worker 优先，失败回退主线程 */
async function executeHighlightTask(
	input: HighlightCodeInput,
	lang: string,
	cacheable: boolean,
	key: string
): Promise<HighlightedCode> {
	try {
		const result = await postTask('highlight', {
			kind: 'highlight',
			text: input.text,
			lang,
			colorScheme: input.colorScheme,
		});
		if (result.kind !== 'highlight') {
			throw new Error('渲染 worker 返回类型不匹配');
		}
		const highlighted: HighlightedCode = {
			html: result.html,
			lang: result.lang,
			degraded: result.degraded,
		};
		if (cacheable) highlightResultCache.set(key, highlighted);
		return highlighted;
	} catch {
		return highlightOnMain(input, lang);
	}
}

/**
 * 高亮整段代码：空文本、超上限输入在主线程直接降级，避免无谓的跨线程开销。
 */
export function highlightCodeInWorker(input: HighlightCodeInput): Promise<HighlightedCode> {
	const lang = input.lang || 'plaintext';
	if (input.text.length === 0) {
		return Promise.resolve({ html: '', lang, degraded: false });
	}
	if (input.text.length > AGENT_RENDER_MAX_HIGHLIGHT_CHARS || exceedsRenderLineLimits(input.text)) {
		return Promise.resolve({ html: '', lang, degraded: true });
	}
	const cacheable = input.text.length <= HIGHLIGHT_CACHE_MAX_INPUT_CHARS;
	const key = cacheable ? hashRenderKey(['highlight', lang, input.colorScheme, input.text]) : '';
	if (cacheable) {
		const cached = highlightResultCache.get(key);
		if (cached) return Promise.resolve(cached);
		const inFlight = highlightInFlight.get(key);
		if (inFlight) return inFlight;
	}
	const task = executeHighlightTask(input, lang, cacheable, key);
	return cacheable ? trackInFlight(highlightInFlight, key, task) : task;
}
