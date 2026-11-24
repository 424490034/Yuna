/**
 * daemonClient 缓存单测 — 真实本地端点下的凭据/端点短 TTL 复用与鉴权失效。
 */

import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import * as credentialCore from '../credentialCore';
import { createDaemonClient, resolveClientRuntimeDir } from '../daemonClient';
import * as endpointCore from '../endpointCore';
import { writeEndpointPort } from '../endpointCore';

/** 假守护进程：按行响应请求 */
interface FakeBroker {
	close(): Promise<void>;
	failAuthOnce(): void;
}

/** 启动假守护进程并写入端点信息 */
async function startFakeBroker(runtimeDir: string): Promise<FakeBroker> {
	const endpoint = endpointCore.resolveDaemonEndpoint(runtimeDir);
	let failAuth = false;
	const server = net.createServer((socket) => {
		let buffer = '';
		socket.on('data', (chunk: Buffer) => {
			buffer += chunk.toString('utf8');
			let index = buffer.indexOf('\n');
			while (index >= 0) {
				const line = buffer.slice(0, index);
				buffer = buffer.slice(index + 1);
				const parsed = JSON.parse(line) as { id?: string };
				const id = parsed.id ?? '';
				if (failAuth) {
					failAuth = false;
					socket.write(`${JSON.stringify({ id, ok: false, error: 'daemon authentication failed' })}\n`);
				} else {
					socket.write(`${JSON.stringify({ id, ok: true, result: { pid: process.pid } })}\n`);
				}
				index = buffer.indexOf('\n');
			}
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		if (endpoint.kind === 'unix') {
			server.listen(endpoint.path, () => resolve());
		} else {
			server.listen(0, endpoint.host, () => resolve());
		}
	});
	if (endpoint.kind === 'tcp') {
		const address = server.address();
		if (!address || typeof address === 'string') throw new Error('fake broker has no tcp address');
		writeEndpointPort(endpoint.portFile, address.port);
	}
	return {
		close: () =>
			new Promise<void>((resolve) => {
				server.close(() => resolve());
			}),
		failAuthOnce: () => {
			failAuth = true;
		},
	};
}

describe('daemonClient 缓存', () => {
	let dir: string;
	let runtimeDir: string;
	let broker: FakeBroker;

	beforeEach(async () => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-cache-'));
		runtimeDir = resolveClientRuntimeDir(dir, dir);
		fs.mkdirSync(runtimeDir, { recursive: true });
		broker = await startFakeBroker(runtimeDir);
	});

	afterEach(async () => {
		await broker.close();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('多次请求复用同一凭据与端点解析结果', async () => {
		const credentialSpy = jest.spyOn(credentialCore, 'readOrCreateCredential');
		const portSpy = jest.spyOn(endpointCore, 'readEndpointPort');
		const client = await createDaemonClient({
			userDataDir: dir,
			projectDir: dir,
			brokerScriptPath: path.join(dir, 'missing-broker.js'),
		});
		try {
			await client.request({ op: 'ping' });
			await client.request({ op: 'ping' });
			expect(credentialSpy).toHaveBeenCalledTimes(1);
			expect(portSpy).toHaveBeenCalledTimes(1);
		} finally {
			client.close();
			credentialSpy.mockRestore();
			portSpy.mockRestore();
		}
	});

	it('鉴权失败后失效凭据缓存并重新读取', async () => {
		const credentialSpy = jest.spyOn(credentialCore, 'readOrCreateCredential');
		const client = await createDaemonClient({
			userDataDir: dir,
			projectDir: dir,
			brokerScriptPath: path.join(dir, 'missing-broker.js'),
		});
		try {
			await client.request({ op: 'ping' });
			broker.failAuthOnce();
			await expect(client.request({ op: 'ping' })).rejects.toThrow('authentication failed');
			await client.request({ op: 'ping' });
			expect(credentialSpy).toHaveBeenCalledTimes(2);
		} finally {
			client.close();
			credentialSpy.mockRestore();
		}
	});
});
