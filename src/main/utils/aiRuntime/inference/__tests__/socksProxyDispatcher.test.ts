/**
 * @jest-environment node
 */

/**
 * SOCKS 代理 dispatcher 单测：真实 SOCKS5 握手隧道 + 绕过规则直连。
 */

import * as http from 'node:http';
import * as net from 'node:net';
import * as tls from 'node:tls';
import type { AddressInfo } from 'node:net';
import { createSocksProxyDispatcher } from '../socksProxyDispatcher';

// info 真实隧道测试在并发跑测时可能超过默认 5s
jest.setTimeout(20_000);

/** 假 SOCKS5 服务端句柄 */
interface FakeSocksServer {
	/** 监听端口 */
	port: number;
	/** 关闭服务端 */
	close: () => Promise<void>;
}

/** 启动目标 HTTP 服务（返回 ok 文本） */
function startTargetServer(): Promise<{ port: number; close: () => Promise<void> }> {
	return new Promise((resolve) => {
		const server = http.createServer((_req, res) => {
			res.writeHead(200, { 'content-type': 'text/plain' });
			res.end('ok');
		});
		server.listen(0, '127.0.0.1', () => {
			const address = server.address() as AddressInfo;
			resolve({
				port: address.port,
				close: () => new Promise<void>((done) => server.close(() => done())),
			});
		});
	});
}

/** 启动无认证 SOCKS5 服务端（支持 IPv4/域名目标，收到连接后转发到目标） */
function startSocks5Server(): Promise<FakeSocksServer> {
	return new Promise((resolve) => {
		const server = net.createServer((socket) => {
			let buffer = Buffer.alloc(0);
			let stage: 'greeting' | 'request' | 'done' = 'greeting';

			const onData = (chunk: Buffer): void => {
				if (stage === 'done') {
					return;
				}
				buffer = Buffer.concat([buffer, chunk]);
				if (stage === 'greeting') {
					if (buffer.length < 2) return;
					const methodCount = buffer[1];
					if (buffer.length < 2 + methodCount) return;
					buffer = buffer.subarray(2 + methodCount);
					socket.write(Buffer.from([0x05, 0x00]));
					stage = 'request';
				}
				if (stage === 'request') {
					if (buffer.length < 4) return;
					const atyp = buffer[3];
					let addressLength = 0;
					if (atyp === 0x01) addressLength = 4;
					else if (atyp === 0x04) addressLength = 16;
					else if (atyp === 0x03) {
						if (buffer.length < 5) return;
						addressLength = 1 + buffer[4];
					} else {
						socket.destroy();
						return;
					}
					const total = 4 + addressLength + 2;
					if (buffer.length < total) return;
					let host = '';
					if (atyp === 0x01) {
						host = `${buffer[4]}.${buffer[5]}.${buffer[6]}.${buffer[7]}`;
					} else if (atyp === 0x03) {
						host = buffer.subarray(5, 5 + buffer[4]).toString('utf8');
					}
					const portOffset = 4 + addressLength;
					const port = buffer.readUInt16BE(portOffset);
					const leftover = buffer.subarray(total);
					buffer = Buffer.alloc(0);
					stage = 'done';
					socket.off('data', onData);

					const target = net.connect({ host, port }, () => {
						socket.write(
							Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]),
						);
						if (leftover.length > 0) {
							target.write(leftover);
						}
						socket.pipe(target);
						target.pipe(socket);
					});
					target.once('error', () => {
						socket.write(Buffer.from([0x05, 0x01, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
						socket.destroy();
					});
				}
			};
			socket.on('data', onData);
			socket.on('error', () => undefined);
		});
		server.listen(0, '127.0.0.1', () => {
			const address = server.address() as AddressInfo;
			resolve({
				port: address.port,
				close: () => new Promise<void>((done) => server.close(() => done())),
			});
		});
	});
}

describe('createSocksProxyDispatcher', () => {
	beforeEach(() => {
		// info undici 7 在 jsdom 下需要 MessagePort 全局
		(globalThis as { MessagePort?: unknown }).MessagePort ??= class MessagePort {};
	});

	it('通过 SOCKS5 隧道完成 HTTP 请求', async () => {
		const target = await startTargetServer();
		const socks = await startSocks5Server();
		const { Agent, request } = await import('undici');
		const dispatcher = createSocksProxyDispatcher(
			{ Agent, net, tls },
			`socks5://127.0.0.1:${socks.port}`,
			[],
		);
		try {
			const response = await request(`http://127.0.0.1:${target.port}/`, {
				dispatcher,
			});
			expect(response.statusCode).toBe(200);
			expect(await response.body.text()).toBe('ok');
		} finally {
			await dispatcher.close();
			await socks.close();
			await target.close();
		}
	});

	it('函数源码可独立解析（Worker 字符串化注入前提）', () => {
		const source = createSocksProxyDispatcher.toString();
		const factory = new Function(
			`return (${source})`,
		)() as typeof createSocksProxyDispatcher;
		expect(typeof factory).toBe('function');
	});

	it('绕过规则命中时直连（不依赖 SOCKS 服务端）', async () => {
		const target = await startTargetServer();
		const { Agent, request } = await import('undici');
		const dispatcher = createSocksProxyDispatcher(
			{ Agent, net, tls },
			'socks5://127.0.0.1:1',
			['127.0.0.1'],
		);
		try {
			const response = await request(`http://127.0.0.1:${target.port}/`, {
				dispatcher,
			});
			expect(response.statusCode).toBe(200);
			expect(await response.body.text()).toBe('ok');
		} finally {
			await dispatcher.close();
			await target.close();
		}
	});
});
