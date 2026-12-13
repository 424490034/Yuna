/**
 * 主循环 provider 请求的实时诊断记录：响应头、数据帧、保活心跳与重试。
 * 每次请求创建一条追踪，连接线据此展示「等待响应 / 等待首事件 / 无数据」等相位；
 * 落定后仍保留长静默与重试记录，供静默提示使用。计数按帧累计，落定封存。
 */

// 落定回复仍保留的静默记录门槛（毫秒）
export const REQUEST_SILENCE_RECORD_MS = 60_000;

/** 一次请求的响应头快照 */
export interface RequestResponseSnapshot {
	/** 响应头到达时刻（epoch 毫秒） */
	at: number;
	/** HTTP 状态码（缺失时未知） */
	status?: number;
	/** 响应 id（请求 id） */
	requestId?: string;
	/** 传输类型 */
	transport: 'http' | 'websocket';
	/** 响应头（键小写；已剔除 set-cookie） */
	headers?: Record<string, string>;
}

/** 一次 provider 重试 */
export interface RequestRetrySnapshot {
	/** 当前第几次重试（1 起） */
	attempt: number;
	/** 重试上限（未知则省略） */
	maxAttempts?: number;
	/** 重试发生时刻（epoch 毫秒） */
	at: number;
	/** 退避时长（毫秒） */
	delayMs: number;
	/** 失败状态码（缺失时未知） */
	status?: number;
	/** 失败原因文案（缺失时未知） */
	reason?: string;
}

/** 请求追踪身份 */
export interface RequestTraceIdentity {
	/** 追踪自增 id */
	id: number;
	/** provider 标识 */
	provider: string;
	/** 模型标识 */
	model: string;
	/** 基址主机（无则省略） */
	host?: string;
}

/** 请求追踪的纯数据快照（跨进程传输） */
export interface RequestTraceSnapshot extends RequestTraceIdentity {
	/** 请求发出时刻（epoch 毫秒） */
	startedAt: number;
	/** 当前尝试序号（1 起） */
	attempt: number;
	/** 已发生的重试（按序） */
	retries: RequestRetrySnapshot[];
	/** 当前尝试的响应头（未到则省略） */
	response?: RequestResponseSnapshot;
	/** 当前尝试首个数据帧时刻 */
	firstFrameAt?: number;
	/** 当前尝试最近数据帧时刻 */
	lastFrameAt?: number;
	/** 当前尝试最近保活心跳时刻 */
	lastPingAt?: number;
	/** 最近数据帧事件名 */
	lastEvent?: string;
	/** 累计数据帧数 */
	frames: number;
	/** 累计保活心跳数 */
	pings: number;
	/** 累计帧字符数 */
	chars: number;
	/** 已发生的最长帧间静默（毫秒） */
	longestGapMs: number;
	/** 结束时刻（存活时省略） */
	endedAt?: number;
}

// 追踪 id 自增源
let traceSeq = 0;

/** 剔除 set-cookie 并统一小写键的响应头副本 */
function normalizeHeaders(headers: Record<string, string>): Record<string, string> {
	const out: Record<string, string> = {};
	for (const name of Object.keys(headers)) {
		const key = name.toLowerCase();
		if (key !== 'set-cookie') {
			out[key] = headers[name];
		}
	}
	return out;
}

/** 单次 provider 请求的实时追踪（记录响应/帧/心跳/重试；落定封存） */
export class RequestTrace {
	/** 追踪自增 id */
	readonly id: number;
	/** provider 标识 */
	readonly provider: string;
	/** 模型标识 */
	readonly model: string;
	/** 基址主机 */
	readonly host: string | undefined;
	/** 请求发出时刻 */
	readonly startedAt: number;
	// 当前尝试序号
	#attempt = 1;
	// 已发生重试
	#retries: RequestRetrySnapshot[] = [];
	// 当前尝试响应头
	#response: RequestResponseSnapshot | undefined;
	// 当前尝试首个数据帧时刻
	#firstFrameAt: number | undefined;
	// 当前尝试最近数据帧时刻
	#lastFrameAt: number | undefined;
	// 当前尝试最近心跳时刻
	#lastPingAt: number | undefined;
	// 最近数据帧事件名
	#lastEvent: string | undefined;
	// 累计数据帧
	#frames = 0;
	// 累计心跳
	#pings = 0;
	// 累计字符
	#chars = 0;
	// 最长帧间静默
	#longestGapMs = 0;
	// 结束时刻
	#endedAt: number | undefined;

	constructor(identity: Omit<RequestTraceIdentity, 'id'>, now = Date.now()) {
		this.id = ++traceSeq;
		this.provider = identity.provider;
		this.model = identity.model;
		this.host = identity.host;
		this.startedAt = now;
	}

	/** 结束时刻（存活时为 undefined） */
	get endedAt(): number | undefined {
		return this.#endedAt;
	}

	/** 当前尝试序号 */
	get attempt(): number {
		return this.#attempt;
	}

	/** 记录响应头到达（每次尝试一次） */
	noteResponse(meta: {
		at?: number;
		status?: number;
		requestId?: string;
		headers?: Record<string, string>;
	}): void {
		if (this.#endedAt !== undefined) return;
		this.#response = {
			at: meta.at ?? Date.now(),
			status: meta.status,
			requestId: meta.requestId,
			transport: 'http',
			headers: meta.headers ? normalizeHeaders(meta.headers) : undefined,
		};
	}

	/** 记录一个数据帧（事件名与字符数可选） */
	noteFrame(eventName: string | undefined, chars = 0, now = Date.now()): void {
		if (this.#endedAt !== undefined) return;
		const last = this.#lastFrameAt;
		this.#frames += 1;
		this.#chars += chars;
		this.#lastEvent = eventName;
		this.#lastFrameAt = now;
		if (last === undefined) {
			this.#firstFrameAt = now;
		} else {
			this.#longestGapMs = Math.max(this.#longestGapMs, now - last);
		}
	}

	/** 记录一次保活心跳（SSE 注释 / ping 帧） */
	notePing(now = Date.now()): void {
		if (this.#endedAt !== undefined) return;
		this.#pings += 1;
		this.#lastPingAt = now;
	}

	/** 进入下一次尝试（工具步边界）：重置尝试作用域事实 */
	beginAttempt(): void {
		if (this.#endedAt !== undefined) return;
		this.#attempt += 1;
		this.#response = undefined;
		this.#firstFrameAt = undefined;
		this.#lastFrameAt = undefined;
		this.#lastPingAt = undefined;
	}

	/** 承接上一尝试已发生的重试（跨尝试累积，供落定后静默提示） */
	seedRetries(retries: RequestRetrySnapshot[]): void {
		if (this.#endedAt !== undefined) return;
		this.#retries.push(...retries);
	}

	/** 记录一次 provider 重试：结算上一尝试的静默并重置尝试事实 */
	noteRetry(retry: RequestRetrySnapshot): void {
		if (this.#endedAt !== undefined) return;
		const since = this.#lastFrameAt ?? this.#response?.at;
		if (since !== undefined) {
			this.#longestGapMs = Math.max(this.#longestGapMs, retry.at - since);
		}
		this.#retries.push(retry);
		this.#response = undefined;
		this.#firstFrameAt = undefined;
		this.#lastFrameAt = undefined;
		this.#lastPingAt = undefined;
	}

	/** 结束追踪并封存（回复落定或请求释放） */
	end(now = Date.now()): void {
		if (this.#endedAt !== undefined) return;
		this.#endedAt = now;
	}

	/** 纯数据快照 */
	snapshot(): RequestTraceSnapshot {
		return {
			id: this.id,
			provider: this.provider,
			model: this.model,
			host: this.host,
			startedAt: this.startedAt,
			attempt: this.#attempt,
			retries: [...this.#retries],
			response: this.#response,
			firstFrameAt: this.#firstFrameAt,
			lastFrameAt: this.#lastFrameAt,
			lastPingAt: this.#lastPingAt,
			lastEvent: this.#lastEvent,
			frames: this.#frames,
			pings: this.#pings,
			chars: this.#chars,
			longestGapMs: this.#longestGapMs,
			endedAt: this.#endedAt,
		};
	}
}

