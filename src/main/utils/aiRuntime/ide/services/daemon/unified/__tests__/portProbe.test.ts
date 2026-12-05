/**
 * portProbe 单测 —— 占用、空闲、权限与未知错误的绑定预检分类。
 */

import net from 'node:net';

import { classifyPortBindError, probePortBindable } from '../portProbe';

/** 启动临时监听并返回端口 */
async function listenOnEphemeralPort(): Promise<{ server: net.Server; port: number }> {
	const server = net.createServer();
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => resolve());
	});
	const address = server.address();
	if (address === null || typeof address === 'string') throw new Error('缺少监听端口');
	return { server, port: address.port };
}

/** 关闭临时监听 */
async function closeServer(server: net.Server): Promise<void> {
	await new Promise<void>((resolve, reject) => {
		server.close((error) => (error ? reject(error) : resolve()));
	});
}

/** 构造带错误码的异常对象 */
function errno(code: string, message: string): NodeJS.ErrnoException {
	return Object.assign(new Error(message), { code });
}

describe('端口绑定预检', () => {
	it('已监听端口判定为占用', async () => {
		const { server, port } = await listenOnEphemeralPort();
		try {
			const result = await probePortBindable('127.0.0.1', port);
			expect(result.status).toBe('occupied');
			if (result.status === 'occupied') {
				expect(result.code).toBe('EADDRINUSE');
			}
		} finally {
			await closeServer(server);
		}
	});

	it('空闲端口判定为可绑定', async () => {
		const { server, port } = await listenOnEphemeralPort();
		await closeServer(server);
		await expect(probePortBindable('127.0.0.1', port)).resolves.toEqual({ status: 'free' });
	});

	it('无法指派的地址视为未知错误，不判定为占用', async () => {
		const result = await probePortBindable('192.0.2.1', 9, 200);
		expect(result.status).toBe('unknown');
	});

	it('EADDRINUSE 归类为占用', () => {
		expect(classifyPortBindError(errno('EADDRINUSE', 'address already in use'))).toMatchObject({
			status: 'occupied',
			code: 'EADDRINUSE',
		});
	});

	it('EACCES 与 EPERM 归类为权限拒绝', () => {
		expect(classifyPortBindError(errno('EACCES', 'permission denied')).status).toBe('denied');
		expect(classifyPortBindError(errno('EPERM', 'operation not permitted')).status).toBe('denied');
	});

	it('其他错误码归类为未知', () => {
		expect(classifyPortBindError(errno('EADDRNOTAVAIL', 'cannot assign address'))).toMatchObject({
			status: 'unknown',
			code: 'EADDRNOTAVAIL',
		});
	});
});
