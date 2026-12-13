/**
 * 请求实时追踪的宿主：按线程创建追踪句柄，向渲染层推送里程碑快照（节流）。
 * 采集开关关闭时全部入口短路零开销；帧/心跳快照最多每秒一次，避免高频 IPC。
 */
import {
	RequestTrace,
	type RequestRetrySnapshot,
	type RequestTraceSnapshot,
} from './requestTraceCore';

// 采集开关：关闭后新请求不再建追踪，所有句柄方法立即短路
let enabled = true;

/** 设置采集开关 */
export function setRequestTraceEnabled(next: boolean): void {
	enabled = next;
}

/** 当前采集开关 */
export function isRequestTraceEnabled(): boolean {
	return enabled;
}

// 里程碑快照最小间隔（毫秒）
const EMIT_INTERVAL_MS = 1_000;

// 各线程待承接的重试（失败后退避期间登记，下一次请求建追踪时并入）
const pendingRetriesByThread = new Map<string, RequestRetrySnapshot[]>();

/** 创建追踪的入参 */
export interface RequestTraceBeginOptions {
	/** 会话线程 id */
	threadId: string;
	/** provider 标识 */
	provider: string;
	/** 模型标识 */
	model: string;
	/** 基址主机（可选） */
	host?: string;
	/** 里程碑快照回调（节流后触发） */
	emit: (state: RequestTraceSnapshot) => void;
}

/** 追踪句柄（采集关闭时为空实现） */
export interface RequestTraceHandle {
	/** 记录响应头到达 */
	noteResponse(meta: {
		at?: number;
		status?: number;
		requestId?: string;
		headers?: Record<string, string>;
	}): void;
	/** 记录一个数据帧 */
	noteFrame(eventName: string | undefined, chars?: number): void;
	/** 记录一次保活心跳 */
	notePing(): void;
	/** 进入下一次尝试 */
	beginAttempt(): void;
	/** 结束追踪 */
	end(): void;
}

// 采集关闭时共用的空实现
const NOOP_HANDLE: RequestTraceHandle = {
	noteResponse: () => undefined,
	noteFrame: () => undefined,
	notePing: () => undefined,
	beginAttempt: () => undefined,
	end: () => undefined,
};

/** 创建一次请求追踪并推送起始快照（采集关闭时返回空实现） */
export function beginRequestTrace(options: RequestTraceBeginOptions): RequestTraceHandle {
	if (!enabled) {
		return NOOP_HANDLE;
	}
	const trace = new RequestTrace({
		provider: options.provider,
		model: options.model,
		host: options.host,
	});
	// 承接上一尝试已发生的重试，保证落定后仍可提示「共重试 N 次」
	const pending = pendingRetriesByThread.get(options.threadId);
	if (pending && pending.length > 0) {
		trace.seedRetries(pending);
		pendingRetriesByThread.delete(options.threadId);
	}
	// 最近一次快照推送时刻（帧/心跳按间隔节流）
	let lastEmitAt = 0;
	const emit = (force: boolean): void => {
		const now = Date.now();
		if (!force && now - lastEmitAt < EMIT_INTERVAL_MS) {
			return;
		}
		lastEmitAt = now;
		try {
			options.emit(trace.snapshot());
		} catch {
			// 观察者异常不影响请求主链路
		}
	};
	// 起始快照：渲染层据此进入「等待响应」相位
	emit(true);
	return {
		noteResponse(meta) {
			trace.noteResponse(meta);
			emit(true);
		},
		noteFrame(eventName, chars = 0) {
			trace.noteFrame(eventName, chars);
			emit(false);
		},
		notePing() {
			trace.notePing();
			emit(false);
		},
		beginAttempt() {
			trace.beginAttempt();
			emit(true);
		},
		end() {
			trace.end();
			emit(true);
		},
	};
}

/** 登记一次 provider 重试（退避期间调用，下一次请求建追踪时并入） */
export function noteRequestRetry(threadId: string, retry: RequestRetrySnapshot): void {
	if (!enabled) return;
	const list = pendingRetriesByThread.get(threadId) ?? [];
	list.push(retry);
	pendingRetriesByThread.set(threadId, list);
}
