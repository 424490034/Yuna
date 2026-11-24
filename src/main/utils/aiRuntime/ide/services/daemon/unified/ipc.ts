/**
 * ipc — 行分隔 JSON 的本地连接封装。
 *
 * 控制模式按 LF 分行；`attach` 成功后切换为原样字节，
 * 切换瞬间缓冲里尚未消费的字节必须完整交给隧道，不能丢失。
 */

import net from 'node:net';
import { StringDecoder } from 'node:string_decoder';

import type { DaemonEndpoint } from './paths';

/** 单帧上限 */
const MAX_FRAME_BYTES = 16 * 1024 * 1024;

/** 连接封装 */
export class LineConnection {
	readonly #socket: net.Socket;
	readonly #decoder = new StringDecoder('utf8');
	#buffer = '';
	#raw: ((chunk: Uint8Array) => void) | undefined;
	#onLine: ((line: string) => void) | undefined;
	#onClose: (() => void) | undefined;
	#closed = false;

	private constructor(socket: net.Socket) {
		this.#socket = socket;
		socket.on('data', (chunk: Buffer) => this.#onData(chunk));
		socket.on('close', () => this.#handleClose());
		socket.on('error', () => this.#handleClose());
	}

	/** 包装已接受的连接 */
	static wrap(socket: net.Socket): LineConnection {
		return new LineConnection(socket);
	}

	/** 是否已关闭 */
	get closed(): boolean {
		return this.#closed;
	}

	/** 开始读取控制行 */
	start(onLine: (line: string) => void, onClose: () => void): void {
		this.#onLine = onLine;
		this.#onClose = onClose;
	}

	/** 发送一行控制消息 */
	send(line: string): void {
		if (this.#closed || this.#socket.destroyed) return;
		this.#socket.write(`${line}\n`);
	}

	/** 一次写出多行控制消息（保持传入顺序） */
	sendLines(lines: readonly string[]): void {
		if (this.#closed || this.#socket.destroyed || lines.length === 0) return;
		this.#socket.write(`${lines.join('\n')}\n`);
	}

	/** 发送原始字节（隧道模式） */
	sendRaw(data: Uint8Array): boolean {
		if (this.#closed || this.#socket.destroyed) return false;
		this.#socket.write(data);
		return !this.#socket.writableNeedDrain;
	}

	/** 保持事件循环 */
	ref(): void {
		this.#socket.ref();
	}

	/** 允许进程在空闲时退出 */
	unref(): void {
		this.#socket.unref();
	}

	/** 切换为原样字节隧穿 */
	upgradeRaw(onData: (chunk: Uint8Array) => void): void {
		this.#raw = onData;
		const pending = this.#buffer + this.#decoder.end();
		this.#buffer = '';
		if (pending !== '') onData(Buffer.from(pending, 'utf8'));
	}

	/** 等待发送缓冲排空 */
	drained(): Promise<void> {
		return new Promise<void>((resolve) => {
			if (this.#closed || this.#socket.destroyed) {
				resolve();
				return;
			}
			this.#socket.write('', () => resolve());
		});
	}

	/** 半关闭 */
	end(): void {
		if (!this.#closed) this.#socket.end();
	}

	/** 立即销毁 */
	destroy(): void {
		if (!this.#closed) this.#socket.destroy();
	}

	/** 收到数据 */
	#onData(chunk: Buffer): void {
		if (this.#raw) {
			this.#raw(chunk);
			return;
		}
		this.#buffer += this.#decoder.write(chunk);
		if (Buffer.byteLength(this.#buffer, 'utf8') > MAX_FRAME_BYTES) {
			this.destroy();
			return;
		}
		let index = this.#buffer.indexOf('\n');
		while (index >= 0) {
			const line = this.#buffer.slice(0, index).replace(/\r$/, '');
			this.#buffer = this.#buffer.slice(index + 1);
			this.#onLine?.(line);
			index = this.#buffer.indexOf('\n');
		}
	}

	/** 关闭收口 */
	#handleClose(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#onClose?.();
	}
}

/** 监听端点 */
export interface IpcListener {
	close(): Promise<void>;
}

/** 创建监听 */
export async function listenOnEndpoint(
	endpoint: DaemonEndpoint,
	onConnection: (connection: LineConnection) => void,
): Promise<IpcListener> {
	const server = net.createServer((socket) => {
		socket.setNoDelay(true);
		onConnection(LineConnection.wrap(socket));
	});
	await new Promise<void>((resolve, reject) => {
		const onError = (error: Error): void => {
			server.off('listening', onListening);
			reject(error);
		};
		const onListening = (): void => {
			server.off('error', onError);
			resolve();
		};
		server.once('error', onError);
		server.once('listening', onListening);
		if (endpoint.kind === 'tcp') server.listen(endpoint.port, endpoint.host);
		else server.listen(endpoint.path);
	});
	return {
		close: () =>
			new Promise<void>((resolve) => {
				server.close(() => resolve());
			}),
	};
}

/** 连接端点 */
export function connectToEndpoint(endpoint: DaemonEndpoint, timeoutMs: number): Promise<LineConnection> {
	return new Promise<LineConnection>((resolve, reject) => {
		const socket =
			endpoint.kind === 'tcp'
				? net.connect({ host: endpoint.host, port: endpoint.port })
				: net.connect(endpoint.path);
		const timer = setTimeout(() => {
			socket.destroy();
			reject(new Error(`daemon endpoint ${describeEndpoint(endpoint)} timed out after ${timeoutMs}ms`));
		}, timeoutMs);
		timer.unref?.();
		socket.once('connect', () => {
			clearTimeout(timer);
			socket.setNoDelay(true);
			resolve(LineConnection.wrap(socket));
		});
		socket.once('error', (error) => {
			clearTimeout(timer);
			socket.destroy();
			reject(error);
		});
	});
}

/** 端点描述 */
export function describeEndpoint(endpoint: DaemonEndpoint): string {
	if (endpoint.kind === 'tcp') return `${endpoint.host}:${endpoint.port}`;
	return endpoint.path;
}
