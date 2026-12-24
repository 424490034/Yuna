/**
 * searchStreamClient — 全文搜索流式客户端（fetch SSE 解析）。
 *
 * 平台环境：fetch nodeServer /ide/content-search/rpc（action=contentSearchStream），
 * 增量接收 file-start/match/root-done/done/error 事件，命中先到先回调；
 * 浏览器环境（无平台 electron）：回退聚合 RPC（search:contentSearch），一次性回调。
 * AbortSignal 贯穿：取消时 fetch abort → 主进程 res close → kill rg 进程组。
 */

import { axiosInstance, getServePort } from '../vendor/renderer/packages/ide/src/config/setupAxios';

/** 流式搜索事件（与主进程 SearchStreamEvent 契约一致） */
export interface SearchStreamFileStartEvent {
	type: 'file-start';
	rootKey: string;
	rel: string;
	fileName: string;
}

/** 单条命中追加 */
export interface SearchStreamMatchEvent {
	type: 'match';
	rootKey: string;
	rel: string;
	fileName: string;
	match: {
		line: number;
		endLine: number;
		col: number;
		preview: string;
		ranges: Array<{ start: number; end: number }>;
		isContext?: boolean;
	};
}

/** 某根搜索完成 */
export interface SearchStreamRootDoneEvent {
	type: 'root-done';
	rootKey: string;
}

/** 全部完成（终态） */
export interface SearchStreamDoneEvent {
	type: 'done';
	total: number;
	truncated: boolean;
}

/** 根级或通道级失败 */
export interface SearchStreamErrorEvent {
	type: 'error';
	rootKey: string;
	message: string;
}

/** 流式搜索事件联合 */
export type SearchStreamEvent =
	| SearchStreamFileStartEvent
	| SearchStreamMatchEvent
	| SearchStreamRootDoneEvent
	| SearchStreamDoneEvent
	| SearchStreamErrorEvent;

/** 流式搜索请求选项（与 search:contentSearch 入参同形状） */
export interface SearchStreamRequestOptions {
	query: string;
	matchCase?: boolean;
	wholeWord?: boolean;
	isRegex?: boolean;
	include?: string[];
	exclude?: string[];
	searchExclude?: string[];
	filesExclude?: string[];
	respectGitIgnore?: boolean;
	/** 使用排除设置（与忽略文件层正交；缺省视为开启） */
	respectExcludeSettings?: boolean;
	respectGlobalIgnore?: boolean;
	respectParentIgnore?: boolean;
	followSymlinks?: boolean;
	smartCase?: boolean;
	encoding?: string;
	contextLines?: number;
	maxFileSize?: number;
	maxResults?: number;
	dirScope?: { rootKey?: string; dirRel?: string };
}

/** 搜索选项 → 流式请求体（action/args/yunaWinId 组装） */
function buildStreamBody(options: SearchStreamRequestOptions): Record<string, unknown> {
	let yunaWinId = '';
	try {
		yunaWinId = new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
	} catch {
		yunaWinId = '';
	}
	return {
		action: 'contentSearchStream',
		args: [options],
		yunaWinId,
	};
}

/** 判定平台 electron 注入（与 shell 层同判定；无注入 = 浏览器 mock 模式） */
function hasPlatformElectron(): boolean {
	if (typeof window === 'undefined') {
		return false;
	}
	const candidate = (window as unknown as { electron?: { ipcRenderer?: unknown } }).electron;
	return !!candidate?.ipcRenderer;
}

/** 聚合结果形状（回退路径与主进程 contentSearch 响应一致） */
interface AggregateSearchResp {
	ok?: boolean;
	error?: string;
	groups?: Array<{
		rootKey: string;
		rel: string;
		fileName: string;
		matches: Array<{ line: number; endLine: number; col: number; preview: string; ranges: Array<{ start: number; end: number }>; isContext?: boolean }>;
	}>;
	total?: number;
	truncated?: boolean;
	errors?: Array<{ rootKey: string; message: string }>;
}

/** 浏览器模式回退：聚合 RPC 一次性转事件流（file-start/match 由分组重建） */
async function runAggregateFallback(
	options: SearchStreamRequestOptions,
	onEvent: (event: SearchStreamEvent) => void,
	signal: AbortSignal,
): Promise<void> {
	const body = buildStreamBody(options);
	body.action = 'contentSearch';
	const resp = await axiosInstance.post('/ide/content-search/rpc', body, { signal });
	emitAggregateResponse((resp.data ?? {}) as AggregateSearchResp, onEvent);
}

/** 聚合响应 → 事件流转换（回退路径与非 SSE JSON 响应共用） */
function emitAggregateResponse(r: AggregateSearchResp, onEvent: (event: SearchStreamEvent) => void): void {
	if (r.ok === false) {
		onEvent({ type: 'error', rootKey: '', message: r.error || 'search-rpc-failed' });
		onEvent({ type: 'done', total: 0, truncated: false });
		return;
	}
	for (const e of r.errors ?? []) {
		onEvent({ type: 'error', rootKey: e.rootKey, message: e.message });
	}
	for (const g of r.groups ?? []) {
		onEvent({ type: 'file-start', rootKey: g.rootKey, rel: g.rel, fileName: g.fileName });
		for (const m of g.matches) {
			onEvent({ type: 'match', rootKey: g.rootKey, rel: g.rel, fileName: g.fileName, match: m });
		}
	}
	onEvent({ type: 'done', total: r.total ?? 0, truncated: r.truncated === true });
}

/**
 * SSE 文本流解析器：跨 chunk 缓冲，按空行切分事件块，
 * 解析 `event:` 与 `data:` 行后回调。解析失败的事件块静默跳过（与服务端心跳兼容）。
 */
export function createSseParser(onEvent: (event: SearchStreamEvent) => void): { push: (chunk: string) => void; flush: () => void } {
	let buffer = '';
	const dispatch = (block: string): void => {
		let eventName = '';
		const dataLines: string[] = [];
		for (const rawLine of block.split('\n')) {
			const line = rawLine.replace(/\r$/, '');
			if (line.startsWith('event:')) {
				eventName = line.slice(6).trim();
			} else if (line.startsWith('data:')) {
				dataLines.push(line.slice(5).trimStart());
			}
		}
		if (!eventName || dataLines.length === 0) {
			return;
		}
		try {
			onEvent(JSON.parse(dataLines.join('\n')) as SearchStreamEvent);
		} catch {
			// 非法 JSON 事件块跳过（不影响后续事件）
		}
	};
	return {
		push(chunk: string): void {
			buffer += chunk;
			// info 事件块以空行（\n\n）分隔；最后一块可能不完整留在缓冲
			let sep = buffer.indexOf('\n\n');
			while (sep >= 0) {
				dispatch(buffer.slice(0, sep));
				buffer = buffer.slice(sep + 2);
				sep = buffer.indexOf('\n\n');
			}
		},
		flush(): void {
			if (buffer.trim()) {
				dispatch(buffer);
				buffer = '';
			}
		},
	};
}

/**
 * 执行流式搜索：平台环境 fetch SSE 增量回调；浏览器环境回退聚合 RPC。
 * signal 触发时中断请求（主进程经 res close 同步 kill rg）。
 * 通道级失败（HTTP 非 200 / 网络错误）抛出异常，由调用方呈现。
 */
export async function runSearchStream(
	options: SearchStreamRequestOptions,
	onEvent: (event: SearchStreamEvent) => void,
	signal: AbortSignal,
): Promise<void> {
	// 浏览器 mock 模式：聚合回退（保持功能可用）
	if (!hasPlatformElectron()) {
		await runAggregateFallback(options, onEvent, signal);
		return;
	}
	// info 绝对地址：页面由 vite dev server / file:// 加载，相对路径 fetch 到不了 nodeServer
	const resp = await fetch(`http://127.0.0.1:${getServePort()}/api/ide/content-search/rpc`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(buildStreamBody(options)),
		signal,
	});
	if (!resp.ok || !resp.body) {
		throw new Error(`search-stream-http-${resp.status}`);
	}
	// info 非 SSE JSON 响应（异常注册路径回退聚合）：content-type 判定后一次性转事件流
	const contentType = resp.headers.get('content-type') ?? '';
	if (!contentType.includes('text/event-stream')) {
		emitAggregateResponse((await resp.json()) as AggregateSearchResp, onEvent);
		return;
	}
	const parser = createSseParser(onEvent);
	const reader = resp.body.getReader();
	const decoder = new TextDecoder();
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			parser.push(decoder.decode(value, { stream: true }));
		}
		parser.flush();
	} finally {
		reader.releaseLock();
	}
}
