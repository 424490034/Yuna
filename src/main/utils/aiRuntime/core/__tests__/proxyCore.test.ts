import * as net from 'node:net';
import {
	isLocalOrMetadataHost,
	shouldBypassProxy,
	proxyLogTarget,
	connectProxiedSocket,
	ProxyTunnelError,
	ProxyTunnelTimeoutError,
	ProxyTunnelAbortError,
} from '../proxyCore';

/** 静默代理服务器（接受连接但永不回 CONNECT 响应，用于超时/取消路径验证） */
interface SilentProxyServer {
	url: string;
	accepted: Promise<net.Socket>;
	close(): Promise<void>;
}

async function createSilentProxyServer(): Promise<SilentProxyServer> {
	const sockets = new Set<net.Socket>();
	let resolveAccepted!: (socket: net.Socket) => void;
	const accepted = new Promise<net.Socket>((resolve) => {
		resolveAccepted = resolve;
	});
	const server = net.createServer((socket) => {
		sockets.add(socket);
		socket.resume();
		socket.on('end', () => socket.destroy());
		socket.once('close', () => sockets.delete(socket));
		resolveAccepted(socket);
	});

	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '127.0.0.1', resolve);
	});

	const address = server.address();
	if (!address || typeof address === 'string') {
		throw new Error('expected TCP listener address');
	}

	return {
		url: `http://127.0.0.1:${address.port}`,
		accepted,
		async close() {
			for (const socket of sockets) socket.destroy();
			await new Promise<void>((resolve) => server.close(() => resolve()));
		},
	};
}

/** 等待 socket 关闭（验证失败路径的资源清理） */
async function waitForSocketClose(socket: net.Socket): Promise<void> {
	if (socket.destroyed) return;
	await new Promise<void>((resolve) => socket.once('close', () => resolve()));
}

describe('proxyCore', () => {
	describe('isLocalOrMetadataHost', () => {
		it('localhost 系主机名命中', () => {
			expect(isLocalOrMetadataHost('localhost')).toBe(true);
			expect(isLocalOrMetadataHost('foo.localhost')).toBe(true);
			expect(isLocalOrMetadataHost('metadata.google.internal')).toBe(true);
		});

		it('IPv4 回环与私有网段命中', () => {
			expect(isLocalOrMetadataHost('127.0.0.1')).toBe(true);
			expect(isLocalOrMetadataHost('10.0.0.5')).toBe(true);
			expect(isLocalOrMetadataHost('0.0.0.0')).toBe(true);
			expect(isLocalOrMetadataHost('192.168.1.1')).toBe(true);
			expect(isLocalOrMetadataHost('172.16.0.1')).toBe(true);
			expect(isLocalOrMetadataHost('172.31.255.255')).toBe(true);
		});

		it('链路本地/IMDS 命中', () => {
			expect(isLocalOrMetadataHost('169.254.169.254')).toBe(true);
			expect(isLocalOrMetadataHost('169.254.170.2')).toBe(true);
		});

		it('IPv6 回环/链路本地/唯一本地命中（含方括号）', () => {
			expect(isLocalOrMetadataHost('::1')).toBe(true);
			expect(isLocalOrMetadataHost('[::1]')).toBe(true);
			expect(isLocalOrMetadataHost('::')).toBe(true);
			expect(isLocalOrMetadataHost('fe80::1')).toBe(true);
			expect(isLocalOrMetadataHost('fc00::1')).toBe(true);
			expect(isLocalOrMetadataHost('fd00:ec2::254')).toBe(true);
		});

		it('公网地址不命中', () => {
			expect(isLocalOrMetadataHost('api.anthropic.com')).toBe(false);
			expect(isLocalOrMetadataHost('8.8.8.8')).toBe(false);
			expect(isLocalOrMetadataHost('172.32.0.1')).toBe(false);
			expect(isLocalOrMetadataHost('2001:db8::1')).toBe(false);
		});
	});

	describe('shouldBypassProxy', () => {
		const url = (raw: string) => new URL(raw);

		it('本地/元数据主机恒绕过（无视规则）', () => {
			expect(shouldBypassProxy(url('http://localhost:3000'), [])).toBe(true);
			expect(shouldBypassProxy(url('http://127.0.0.1:8080'), [])).toBe(true);
			expect(shouldBypassProxy(url('https://169.254.169.254/'), [])).toBe(true);
		});

		it('空规则不绕过公网', () => {
			expect(shouldBypassProxy(url('https://api.openai.com/v1'), [])).toBe(false);
		});

		it('`*` 通配全绕过', () => {
			expect(shouldBypassProxy(url('https://api.openai.com/v1'), ['*'])).toBe(true);
		});

		it('精确主机与子域匹配', () => {
			expect(shouldBypassProxy(url('https://example.com/'), ['example.com'])).toBe(true);
			expect(shouldBypassProxy(url('https://a.example.com/'), ['example.com'])).toBe(true);
			expect(shouldBypassProxy(url('https://badexample.com/'), ['example.com'])).toBe(false);
		});

		it('点前缀后缀匹配', () => {
			expect(shouldBypassProxy(url('https://a.example.com/'), ['.example.com'])).toBe(true);
			expect(shouldBypassProxy(url('https://example.com/'), ['.example.com'])).toBe(true);
			expect(shouldBypassProxy(url('https://other.com/'), ['.example.com'])).toBe(false);
		});

		it('host:port 端口限定', () => {
			expect(shouldBypassProxy(url('https://example.com:8443/'), ['example.com:8443'])).toBe(
				true
			);
			expect(shouldBypassProxy(url('https://example.com/'), ['example.com:8443'])).toBe(false);
		});

		it('未写端口规则时默认端口推导（https 443 / http 80 / wss 443）', () => {
			expect(shouldBypassProxy(url('https://example.com/'), ['example.com:443'])).toBe(true);
			expect(shouldBypassProxy(url('http://example.com/'), ['example.com:80'])).toBe(true);
			expect(shouldBypassProxy(url('https://example.com/'), ['example.com:80'])).toBe(false);
			// info 安全 websocket 按 443 推导（wss 端点同样受端口限定规则约束）
			expect(shouldBypassProxy(url('wss://example.com/live'), ['example.com:443'])).toBe(
				true
			);
			expect(shouldBypassProxy(url('ws://example.com/live'), ['example.com:80'])).toBe(
				true
			);
		});
	});

	describe('proxyLogTarget', () => {
		it('含凭证 URL 只取 host', () => {
			expect(proxyLogTarget('http://user:secret@127.0.0.1:7890')).toBe('127.0.0.1:7890');
		});

		it('非法 URL 回占位符', () => {
			expect(proxyLogTarget('not a url')).toBe('<unparseable>');
		});
	});

	describe('错误类型', () => {
		it('均为 Error 子类且带 name', () => {
			expect(new ProxyTunnelError('x')).toBeInstanceOf(Error);
			expect(new ProxyTunnelError('x').name).toBe('ProxyTunnelError');
			expect(new ProxyTunnelTimeoutError('x').name).toBe('ProxyTunnelTimeoutError');
			expect(new ProxyTunnelAbortError('x').name).toBe('ProxyTunnelAbortError');
		});
	});

	describe('connectProxiedSocket（真实 socket）', () => {
		it('CONNECT 无响应时超时拒绝并关闭代理侧 socket', async () => {
			const proxy = await createSilentProxyServer();
			try {
				const result = await connectProxiedSocket(
					proxy.url,
					'https://example.test',
					{ timeoutMs: 50 }
				).then(
					() => 'resolved',
					(error: Error) => error
				);
				expect(result).toBeInstanceOf(ProxyTunnelTimeoutError);
				const socket = await proxy.accepted;
				await waitForSocketClose(socket);
				expect(socket.destroyed).toBe(true);
			} finally {
				await proxy.close();
			}
		}, 10_000);

		it('调用方取消时拒绝并关闭进行中的隧道 socket', async () => {
			const proxy = await createSilentProxyServer();
			try {
				const controller = new AbortController();
				const pending = connectProxiedSocket(proxy.url, 'https://example.test', {
					signal: controller.signal,
					timeoutMs: 5_000,
				}).then(
					() => 'resolved',
					(error: Error) => error
				);
				const socket = await proxy.accepted;

				controller.abort();
				const result = await pending;

				expect(result).toBeInstanceOf(ProxyTunnelAbortError);
				await waitForSocketClose(socket);
				expect(socket.destroyed).toBe(true);
			} finally {
				await proxy.close();
			}
		}, 10_000);

		it('已取消的 signal 立即拒绝（不发起连接）', async () => {
			const proxy = await createSilentProxyServer();
			try {
				const controller = new AbortController();
				controller.abort();
				const result = await connectProxiedSocket(proxy.url, 'https://example.test', {
					signal: controller.signal,
				}).then(
					() => 'resolved',
					(error: Error) => error
				);
				expect(result).toBeInstanceOf(ProxyTunnelAbortError);
			} finally {
				await proxy.close();
			}
		}, 10_000);
	});
});
