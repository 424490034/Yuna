// info 推理 Worker 用 SOCKS 代理 dispatcher 工厂
// info Worker 内的 undici 原生 EnvHttpProxyAgent 不支持 SOCKS，本模块用内置 net/tls 实现
// info SOCKS4/SOCKS4a/SOCKS5/SOCKS5h 握手，并包装成 undici Agent 的 connect 连接器
// info 该函数会被字符串化注入推理 Worker，禁止引用模块级外部变量（依赖全部由 deps 传入）

import type * as net from 'node:net';
import type * as tls from 'node:tls';
import type { Agent as UndiciAgent } from 'undici';

/** SOCKS dispatcher 依赖注入（Worker 内由 require 提供） */
export interface SocksProxyDispatcherDeps {
	/** undici Agent 构造器 */
	Agent: typeof UndiciAgent;
	/** Node net 模块 */
	net: typeof net;
	/** Node tls 模块 */
	tls: typeof tls;
}

/** undici connect 连接器入参（仅声明本实现消费的字段） */
export interface SocksConnectorOptions {
	/** 目标主机名 */
	hostname: string;
	/** 目标协议（http: / https:） */
	protocol: string;
	/** 目标端口（字符串） */
	port: string;
	/** TLS servername */
	servername?: string;
}

/** undici connect 连接器回调（成功/失败元组与 undici connector 保持一致） */
export type SocksConnectorCallback = (
	...args: [null, net.Socket | tls.TLSSocket] | [Error, null]
) => void;

/**
 * 创建 SOCKS 代理 dispatcher（自包含实现，可安全注入 Worker）。
 * 绕过规则命中的目标与本地/私网地址走直连。
 */
export function createSocksProxyDispatcher(
	deps: SocksProxyDispatcherDeps,
	proxyUrlStr: string,
	noProxyRules: string[],
): UndiciAgent {
	const { Agent, net: netModule, tls: tlsModule } = deps;
	const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(proxyUrlStr)
		? proxyUrlStr
		: `socks5://${proxyUrlStr}`;
	const proxyUrl = new URL(withScheme);
	const scheme = proxyUrl.protocol.replace(':', '').toLowerCase();
	const proxyHost = proxyUrl.hostname.replace(/^\[|\]$/g, '');
	const proxyPort = Number(proxyUrl.port) || 1080;
	const username = decodeURIComponent(proxyUrl.username || '');
	const password = decodeURIComponent(proxyUrl.password || '');
	const rules = Array.isArray(noProxyRules) ? noProxyRules : [];

	// 判定目标是否为本地/私网主机（恒直连）
	const isLocalHost = (host: string): boolean => {
		const lower = host.toLowerCase();
		if (lower === 'localhost' || lower.endsWith('.localhost')) {
			return true;
		}
		const ip = lower.replace(/^\[|\]$/g, '');
		const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
		if (v4) {
			const a = Number(v4[1]);
			const b = Number(v4[2]);
			if (a === 127 || a === 10 || a === 0) return true;
			if (a === 169 && b === 254) return true;
			if (a === 192 && b === 168) return true;
			if (a === 172 && b >= 16 && b <= 31) return true;
			return false;
		}
		if (ip === '::1' || ip === '::') return true;
		if (/^fe[89ab][0-9a-f]:/.test(ip)) return true;
		if (/^f[cd][0-9a-f]{2}:/.test(ip)) return true;
		return false;
	};

	// 判定目标是否命中绕过规则（与主进程规则语义保持一致）
	const shouldBypass = (host: string, port: number): boolean => {
		const targetHost = host.toLowerCase();
		if (isLocalHost(targetHost)) {
			return true;
		}
		for (const rule of rules) {
			if (rule === '*') {
				return true;
			}
			let ruleHost = rule.toLowerCase();
			let rulePort = '';
			if (ruleHost.includes(']:')) {
				const lastColon = ruleHost.lastIndexOf(':');
				rulePort = ruleHost.slice(lastColon + 1);
				ruleHost = ruleHost.slice(0, lastColon);
			} else if (!ruleHost.includes(']') && ruleHost.includes(':')) {
				const lastColon = ruleHost.lastIndexOf(':');
				rulePort = ruleHost.slice(lastColon + 1);
				ruleHost = ruleHost.slice(0, lastColon);
			}
			ruleHost = ruleHost.replace(/^\[|\]$/g, '');
			if (rulePort && rulePort !== String(port)) {
				continue;
			}
			if (ruleHost.startsWith('.')) {
				const cleanRule = ruleHost.slice(1);
				if (targetHost === cleanRule || targetHost.endsWith(ruleHost)) {
					return true;
				}
			} else if (targetHost === ruleHost || targetHost.endsWith(`.${ruleHost}`)) {
				return true;
			}
		}
		return false;
	};

	// 读取固定长度握手字节，剩余字节回填 socket
	const readExact = (socket: net.Socket, size: number): Promise<Buffer> =>
		new Promise<Buffer>((resolve, reject) => {
			let buffer = Buffer.alloc(0);
			const onData = (chunk: Buffer): void => {
				buffer = Buffer.concat([buffer, chunk]);
				if (buffer.length < size) {
					return;
				}
				cleanup();
				const head = buffer.subarray(0, size);
				const rest = buffer.subarray(size);
				if (rest.length > 0) {
					socket.unshift(rest);
				}
				resolve(head);
			};
			const onError = (error: Error): void => {
				cleanup();
				reject(error);
			};
			const onClose = (): void => {
				cleanup();
				reject(new Error('SOCKS 代理连接已关闭'));
			};
			const cleanup = (): void => {
				socket.off('data', onData);
				socket.off('error', onError);
				socket.off('close', onClose);
			};
			socket.on('data', onData);
			socket.on('error', onError);
			socket.on('close', onClose);
		});

	// 端口编码为两字节大端
	const portBuffer = (port: number): Buffer => {
		const buffer = Buffer.alloc(2);
		buffer.writeUInt16BE(port, 0);
		return buffer;
	};

	// SOCKS5 / SOCKS5h 握手（域名目标统一交给代理解析）
	const handshakeSocks5 = async (
		socket: net.Socket,
		targetHost: string,
		targetPort: number,
	): Promise<void> => {
		const useAuth = Boolean(username || password);
		socket.write(
			Buffer.from(useAuth ? [0x05, 0x02, 0x00, 0x02] : [0x05, 0x01, 0x00]),
		);
		const methodReply = await readExact(socket, 2);
		if (methodReply[0] !== 0x05) {
			throw new Error('SOCKS5 版本非法');
		}
		if (methodReply[1] === 0xff) {
			throw new Error('SOCKS5 代理不接受认证方式');
		}
		if (methodReply[1] === 0x02) {
			const userBytes = Buffer.from(username, 'utf8');
			const passBytes = Buffer.from(password, 'utf8');
			socket.write(
				Buffer.concat([
					Buffer.from([0x01, userBytes.length]),
					userBytes,
					Buffer.from([passBytes.length]),
					passBytes,
				]),
			);
			const authReply = await readExact(socket, 2);
			if (authReply[1] !== 0x00) {
				throw new Error('SOCKS5 用户名密码认证失败');
			}
		} else if (methodReply[1] !== 0x00) {
			throw new Error('SOCKS5 返回不支持的认证方式');
		}

		let addressBytes: Buffer;
		if (netModule.isIPv4(targetHost)) {
			addressBytes = Buffer.from([
				0x01,
				...targetHost.split('.').map((part) => Number(part) & 0xff),
			]);
		} else if (netModule.isIPv6(targetHost)) {
			throw new Error('SOCKS5 暂不支持 IPv6 字面量目标');
		} else {
			const hostBytes = Buffer.from(targetHost, 'utf8');
			addressBytes = Buffer.concat([
				Buffer.from([0x03, hostBytes.length]),
				hostBytes,
			]);
		}
		socket.write(
			Buffer.concat([
				Buffer.from([0x05, 0x01, 0x00]),
				addressBytes,
				portBuffer(targetPort),
			]),
		);
		const reply = await readExact(socket, 4);
		if (reply[1] !== 0x00) {
			throw new Error(`SOCKS5 连接失败（code ${reply[1]}）`);
		}
		if (reply[3] === 0x01) {
			await readExact(socket, 4);
		} else if (reply[3] === 0x04) {
			await readExact(socket, 16);
		} else if (reply[3] === 0x03) {
			const length = (await readExact(socket, 1))[0];
			await readExact(socket, length);
		}
		await readExact(socket, 2);
	};

	// SOCKS4 / SOCKS4a 握手（4a 或域名目标交给代理解析）
	const handshakeSocks4 = async (
		socket: net.Socket,
		targetHost: string,
		targetPort: number,
	): Promise<void> => {
		const userBytes = Buffer.from(username, 'utf8');
		const portBytes = portBuffer(targetPort);
		if (scheme === 'socks4a' || !netModule.isIPv4(targetHost)) {
			socket.write(
				Buffer.concat([
					Buffer.from([0x04, 0x01]),
					portBytes,
					Buffer.from([0x00, 0x00, 0x00, 0x01]),
					userBytes,
					Buffer.from([0x00]),
					Buffer.from(targetHost, 'utf8'),
					Buffer.from([0x00]),
				]),
			);
		} else {
			const ipBytes = Buffer.from(
				targetHost.split('.').map((part) => Number(part) & 0xff),
			);
			socket.write(
				Buffer.concat([
					Buffer.from([0x04, 0x01]),
					portBytes,
					ipBytes,
					userBytes,
					Buffer.from([0x00]),
				]),
			);
		}
		const reply = await readExact(socket, 8);
		if (reply[1] !== 0x5a) {
			throw new Error(`SOCKS4 连接失败（code ${reply[1]}）`);
		}
	};

	// 直连目标（绕过规则命中时）
	const connectDirect = (
		options: SocksConnectorOptions,
		targetHost: string,
		targetPort: number,
		callback: SocksConnectorCallback,
	): void => {
		if (options.protocol === 'https:') {
			const socket = tlsModule.connect(
				{ host: targetHost, port: targetPort, servername: options.servername ?? targetHost },
				() => callback(null, socket),
			);
			socket.once('error', (error: Error) => callback(error, null));
			return;
		}
		const socket = netModule.connect({ host: targetHost, port: targetPort }, () =>
			callback(null, socket),
		);
		socket.once('error', (error: Error) => callback(error, null));
	};

	// undici connect 连接器：按目标决定直连或 SOCKS 隧道
	const connect = (
		options: SocksConnectorOptions,
		callback: SocksConnectorCallback,
	): void => {
		const targetHost = options.hostname.replace(/^\[|\]$/g, '');
		const targetPort = Number(options.port) || (options.protocol === 'https:' ? 443 : 80);
		if (shouldBypass(targetHost, targetPort)) {
			connectDirect(options, targetHost, targetPort, callback);
			return;
		}

		let settled = false;
		const finish = (
			error: Error | null,
			socket?: net.Socket | tls.TLSSocket,
		): void => {
			if (settled) {
				socket?.destroy();
				return;
			}
			settled = true;
			if (error) {
				callback(error, null);
				return;
			}
			if (!socket) {
				callback(new Error('SOCKS 代理未返回连接'), null);
				return;
			}
			callback(null, socket);
		};

		const rawSocket = netModule.connect({ host: proxyHost, port: proxyPort });
		const timer = setTimeout(() => {
			rawSocket.destroy();
			finish(new Error('SOCKS 代理连接超时'));
		}, 30_000);
		const onRawError = (error: Error): void => {
			clearTimeout(timer);
			finish(error);
		};
		rawSocket.once('error', onRawError);
		rawSocket.once('connect', () => {
			void (async () => {
				if (scheme === 'socks4' || scheme === 'socks4a') {
					await handshakeSocks4(rawSocket, targetHost, targetPort);
				} else {
					await handshakeSocks5(rawSocket, targetHost, targetPort);
				}
				clearTimeout(timer);
				rawSocket.off('error', onRawError);
				if (options.protocol === 'https:') {
					const secureSocket = tlsModule.connect(
						{
							socket: rawSocket,
							servername: options.servername ?? targetHost,
						},
						() => finish(null, secureSocket),
					);
					secureSocket.once('error', (error: Error) => finish(error));
					return;
				}
				finish(null, rawSocket);
			})().catch((error: unknown) => {
				clearTimeout(timer);
				rawSocket.destroy();
				finish(error instanceof Error ? error : new Error(String(error)));
			});
		});
	};

	return new Agent({ connect });
}
