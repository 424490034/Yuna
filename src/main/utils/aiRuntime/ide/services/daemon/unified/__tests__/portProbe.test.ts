/**
 * portProbe 单测 —— 占用、空闲与探测失败三种探测结果。
 */

import net from 'node:net';

import { probePortOccupied } from '../portProbe';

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

describe('端口预检探测', () => {
	it('已监听端口判定为占用', async () => {
		const { server, port } = await listenOnEphemeralPort();
		try {
			await expect(probePortOccupied('127.0.0.1', port)).resolves.toBe(true);
		} finally {
			await closeServer(server);
		}
	});

	it('空闲端口判定为未占用', async () => {
		const { server, port } = await listenOnEphemeralPort();
		await closeServer(server);
		await expect(probePortOccupied('127.0.0.1', port)).resolves.toBe(false);
	});

	it('探测异常或超时视为未确认占用，放行启动', async () => {
		await expect(probePortOccupied('192.0.2.1', 9, 50)).resolves.toBe(false);
	});
});
