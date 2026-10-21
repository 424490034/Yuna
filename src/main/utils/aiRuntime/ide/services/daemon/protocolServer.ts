/**
 * protocolServer — 守护进程协议服务端（行分隔 JSON）。
 *
 * 基于 node:net：POSIX 用 Unix domain socket，Windows 用回环 TCP。
 * 分帧规则：UTF-8 文本按 LF 分隔；单帧上限 1 MiB，超限直接断开该连接。
 */

import fs from 'node:fs';
import net from 'node:net';

import type { DaemonEndpoint } from './endpointCore';

/** 单帧上限（字节） */
export const DAEMON_MAX_FRAME_BYTES = 1024 * 1024;

/** 守护进程连接 */
export type DaemonConnection = {
	/** 发送一行（自动补 LF） */
	send: (line: string) => void;
	/** 关闭连接 */
	close: () => void;
	/** 远端地址描述（仅用于日志） */
	peer: string;
	/** 连接关闭回调（可覆盖：由上层登记客户端注销） */
	onClose?: () => void;
};

/** 守护进程服务端 */
export type DaemonServer = {
	/** 实际监听的端点（TCP 形态下 port 为真实端口） */
	endpoint: DaemonEndpoint;
	/** 关闭服务端 */
	close: () => Promise<void>;
};

/** 服务端选项 */
export type DaemonServerOptions = {
	/** 待监听端点 */
	endpoint: DaemonEndpoint;
	/** 收到一行请求的回调 */
	onLine: (connection: DaemonConnection, line: string) => void;
	/** 新连接建立回调（用于登记客户端） */
	onConnection?: (connection: DaemonConnection) => void;
	/** 连接关闭回调 */
	onClose?: (connection: DaemonConnection) => void;
	/** 监听成功回调 */
	onListening?: (endpoint: DaemonEndpoint) => void;
	/** 出错回调 */
	onError?: (error: Error) => void;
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
		const raw = merged.subarray(start, index);
		lines.push(raw.toString('utf8').replace(/\r$/, ''));
		start = index + 1;
	}
	return { lines, rest: merged.subarray(start) };
}

/**
 * 创建守护进程协议服务端。
 * @param options 服务端选项
 * @returns 服务端实例
 */
export async function createDaemonServer(options: DaemonServerOptions): Promise<DaemonServer> {
	const server = net.createServer((socket) => {
		let buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
		const connection: DaemonConnection = {
			peer: socket.remoteAddress ?? 'unknown',
			send: (line: string) => {
				if (socket.destroyed) {
					return;
				}
				socket.write(`${line}\n`, 'utf8');
			},
			close: () => {
				socket.destroy();
			},
		};
		socket.on('data', (chunk: Buffer) => {
			if (buffer.length + chunk.length > DAEMON_MAX_FRAME_BYTES) {
				// info 单帧超限：直接断开该连接（不尝试拼接超大帧）
				socket.destroy();
				return;
			}
			const { lines, rest } = splitLines(buffer, chunk);
			buffer = rest;
			for (const line of lines) {
				options.onLine(connection, line);
			}
		});
		socket.on('close', () => {
			connection.onClose?.();
			options.onClose?.(connection);
		});
		socket.on('error', (err: Error) => {
			options.onError?.(err);
		});
		options.onConnection?.(connection);
	});
	await new Promise<void>((resolve, reject) => {
		const onListenError = (err: Error): void => {
			reject(err);
		};
		server.once('error', onListenError);
		const listenTarget =
			options.endpoint.kind === 'unix'
				? options.endpoint.path
				: { host: options.endpoint.host, port: 0 };
		if (options.endpoint.kind === 'unix') {
			// info 清理陈旧套接字文件：守护进程崩溃后残留的 socket 会让 listen 报 EADDRINUSE，
			// info 导致该作用域永久不可用（Node 不会自动 unlink 已存在的套接字路径）
			try {
				fs.rmSync(options.endpoint.path, { force: true });
			} catch {
				// info 套接字文件不可删除：listen 失败时按错误处理
			}
		}
		server.listen(listenTarget, () => {
			server.off('error', onListenError);
			resolve();
		});
	});
	const address = server.address();
	const actualPort = typeof address === 'object' && address ? address.port : 0;
	const bound: DaemonEndpoint =
		options.endpoint.kind === 'unix'
			? options.endpoint
			: { ...options.endpoint, port: actualPort };
	options.onListening?.(bound);
	return {
		endpoint: bound,
		close: () =>
			new Promise<void>((resolve) => {
				server.close(() => resolve());
				server.unref();
			}),
	};
}
