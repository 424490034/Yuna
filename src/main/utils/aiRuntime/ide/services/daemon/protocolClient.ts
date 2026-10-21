/**
 * protocolClient — 守护进程协议客户端（行分隔 JSON）。
 *
 * 负责：连接端点、LF 分帧解码、按请求标识关联响应、断开时拒绝在途请求。
 * 客户端每次连接前重新读取凭据（凭据文件可能被替换）。
 */

import net from 'node:net';

import type { DaemonEndpoint } from './endpointCore';

/** 单帧上限（字节） */
export const DAEMON_MAX_FRAME_BYTES = 1024 * 1024;

/** 在途请求 */
type PendingRequest = {
	/** 结算回调 */
	resolve: (value: string) => void;
	/** 失败回调 */
	reject: (error: Error) => void;
};

/** 守护进程连接 */
export type DaemonSocket = {
	/** 发送一行（自动补 LF） */
	send: (line: string) => void;
	/** 订阅行到达 */
	onLine: (handler: (line: string) => void) => void;
	/** 关闭连接 */
	close: () => void;
	/** 连接是否仍可用 */
	isOpen: () => boolean;
};

/**
 * 按行切分字节流。
 * @param buffer 累积缓冲
 * @param chunk 新到达字节
 * @returns 完整行与新的累积缓冲
 */
function splitLines(buffer: Buffer<ArrayBufferLike>, chunk: Buffer<ArrayBufferLike>): { lines: string[]; rest: Buffer } {
	const merged = Buffer.concat([buffer, chunk]);
	const lines: string[] = [];
	let start = 0;
	for (;;) {
		const index = merged.indexOf(0x0a, start);
		if (index < 0) {
			break;
		}
		lines.push(merged.subarray(start, index).toString('utf8').replace(/\r$/, ''));
		start = index + 1;
	}
	return { lines, rest: merged.subarray(start) };
}

/**
 * 连接守护进程端点。
 * @param endpoint 端点描述
 * @param options 连接选项（超时与地址解析）
 * @returns 连接实例
 */
export async function connectDaemonSocket(
	endpoint: DaemonEndpoint,
	options: { timeoutMs?: number } = {},
): Promise<DaemonSocket> {
	const timeoutMs = options.timeoutMs ?? 2000;
	const socket = await new Promise<net.Socket>((resolve, reject) => {
		const client = new net.Socket();
		const timer = setTimeout(() => {
			client.destroy();
			reject(new Error(`daemon connect timed out after ${timeoutMs}ms`));
		}, timeoutMs);
		const onError = (err: Error): void => {
			clearTimeout(timer);
			reject(err);
		};
		client.once('error', onError);
		client.once('connect', () => {
			clearTimeout(timer);
			client.off('error', onError);
			resolve(client);
		});
		if (endpoint.kind === 'unix') {
			client.connect(endpoint.path);
		} else {
			client.connect(endpoint.port, endpoint.host);
		}
	});
	let buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
	const handlers = new Set<(line: string) => void>();
	socket.on('data', (chunk: Buffer) => {
		if (buffer.length + chunk.length > DAEMON_MAX_FRAME_BYTES) {
			socket.destroy();
			return;
		}
		const { lines, rest } = splitLines(buffer, chunk);
		buffer = rest;
		for (const line of lines) {
			for (const handler of handlers) {
				handler(line);
			}
		}
	});
	return {
		send: (line: string) => {
			if (socket.destroyed) {
				return;
			}
			socket.write(`${line}\n`, 'utf8');
		},
		onLine: (handler: (line: string) => void) => {
			handlers.add(handler);
		},
		close: () => {
			handlers.clear();
			socket.destroy();
		},
		isOpen: () => !socket.destroyed,
	};
}

/**
 * 按请求标识管理在途请求的关联器。
 */
export class DaemonRequestRegistry {
	/** 在途请求表 */
	readonly pending = new Map<string, PendingRequest>();

	/**
	 * 登记在途请求。
	 * @param id 请求标识
	 * @returns 结算 Promise 与显式回调
	 */
	register(id: string): {
		promise: Promise<string>;
		resolve: (value: string) => void;
		reject: (error: Error) => void;
	} {
		let resolveFn: (value: string) => void = () => undefined;
		let rejectFn: (error: Error) => void = () => undefined;
		const promise = new Promise<string>((resolve, reject) => {
			resolveFn = resolve;
			rejectFn = reject;
		});
		this.pending.set(id, { resolve: resolveFn, reject: rejectFn });
		// info 挂起拒绝：避免在途 Promise 无人接收时产生未处理拒绝
		promise.catch(() => undefined);
		return { promise, resolve: resolveFn, reject: rejectFn };
	}

	/**
	 * 按标识结算在途请求。
	 * @param id 请求标识
	 * @param line 响应行
	 * @returns 是否命中在途请求
	 */
	settle(id: string, line: string): boolean {
		const entry = this.pending.get(id);
		if (!entry) {
			return false;
		}
		this.pending.delete(id);
		entry.resolve(line);
		return true;
	}

	/**
	 * 拒绝全部在途请求（连接断开时调用）。
	 * @param reason 失败原因
	 */
	rejectAll(reason: string): void {
		for (const entry of this.pending.values()) {
			entry.reject(new Error(reason));
		}
		this.pending.clear();
	}
}
