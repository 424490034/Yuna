// info 代理核心纯逻辑（无环境变量依赖，规则由调用方注入）
// info 提供本地/元数据主机判定、绕过规则匹配与 HTTP CONNECT 隧道能力

import * as net from 'node:net';
import * as tls from 'node:tls';
import { aiLogger } from '../../logger';
import { isValidProxyUrl, normalizeProxyUrl } from '../../../../shared/ide/proxySettings';

/** 代理隧道建立失败错误 */
export class ProxyTunnelError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ProxyTunnelError';
	}
}

/** 代理隧道超时错误 */
export class ProxyTunnelTimeoutError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ProxyTunnelTimeoutError';
	}
}

/** 代理隧道取消错误 */
export class ProxyTunnelAbortError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ProxyTunnelAbortError';
	}
}

/**
 * Host:port 形式的代理日志目标。代理 URL 可能携带 basic-auth 凭证，
 * 绝不能把原始值打进日志，仅取 host 部分。
 */
export function proxyLogTarget(proxyUrl: string): string {
	try {
		return new URL(proxyUrl).host;
	} catch {
		return '<unparseable>';
	}
}

/**
 * 判定主机是否为本地或云元数据地址（这些目标永远不应走代理）：
 * localhost、127/8、0/8、10/8、172.16/12、192.168/16、169.254/16（链路本地/IMDS）、
 * IPv6 ::1 / :: / fe80::/10 / fc00::/7。
 */
export function isLocalOrMetadataHost(host: string): boolean {
	const lowerHost = host.toLowerCase();

	// info 主机名：localhost 与云元数据服务
	if (
		lowerHost === 'localhost' ||
		lowerHost.endsWith('.localhost') ||
		lowerHost === 'metadata.google.internal'
	) {
		return true;
	}

	// info 剥离 IPv6 方括号后再做数值判定
	const ip = lowerHost.replace(/^\[|\]$/g, '');

	// info IPv4 回环（127/8）、未指定（0/8）、RFC1918 私有网段与链路本地
	// info （169.254/16 覆盖 IMDS 169.254.169.254 与 ECS 凭证 169.254.170.2）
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

	// info IPv6 回环（::1）、未指定（::）、链路本地（fe80::/10）与唯一本地（fc00::/7）
	if (ip === '::1' || ip === '::') return true;
	if (/^fe[89ab][0-9a-f]:/.test(ip)) return true;
	if (/^f[cd][0-9a-f]{2}:/.test(ip)) return true;

	return false;
}

/**
 * 判定 URL 是否因硬编码的本地/元数据主机或注入的绕过规则而跳过代理。
 * 规则语法：`*` 全通配、`host`（精确或子域）、`.suffix` 后缀、`host:port` 端口限定。
 */
export function shouldBypassProxy(urlObj: URL, noProxyRules: string[]): boolean {
	if (isLocalOrMetadataHost(urlObj.hostname)) {
		return true;
	}
	if (!noProxyRules || noProxyRules.length === 0) {
		return false;
	}

	const targetHost = urlObj.hostname.toLowerCase();
	const targetPort =
		urlObj.port ||
		(urlObj.protocol === 'https:' || urlObj.protocol === 'wss:' ? '443' : '80');

	for (const rule of noProxyRules) {
		if (rule === '*') {
			return true;
		}

		let ruleHost = rule.toLowerCase();
		let rulePort: string | undefined;

		// info 提取规则端口（区分 IPv6 方括号内冒号与 host:port 分隔冒号）
		if (ruleHost.includes(']:')) {
			const lastColon = ruleHost.lastIndexOf(':');
			rulePort = ruleHost.slice(lastColon + 1);
			ruleHost = ruleHost.slice(0, lastColon);
		} else if (!ruleHost.includes(']') && ruleHost.includes(':')) {
			const lastColon = ruleHost.lastIndexOf(':');
			rulePort = ruleHost.slice(lastColon + 1);
			ruleHost = ruleHost.slice(0, lastColon);
		}

		// info 剥离 IPv6 方括号
		ruleHost = ruleHost.replace(/^\[|\]$/g, '');

		// info 规则限定了端口且与目标端口不符时跳过
		if (rulePort && rulePort !== targetPort) {
			continue;
		}

		// info 匹配主机部分
		if (ruleHost.startsWith('.')) {
			const suffix = ruleHost;
			const cleanRule = ruleHost.slice(1);
			if (targetHost === cleanRule || targetHost.endsWith(suffix)) {
				return true;
			}
		} else {
			if (targetHost === ruleHost || targetHost.endsWith(`.${ruleHost}`)) {
				return true;
			}
		}
	}

	return false;
}

/** CONNECT 隧道建立选项 */
export interface ConnectProxiedSocketOptions {
	/** 调用方取消信号（代理 TCP/TLS 握手与 CONNECT 隧道期间生效） */
	signal?: AbortSignal;
	/** 建立最终 TLS 隧道的最长耗时；缺省或非正数表示禁用超时 */
	timeoutMs?: number;
	/** 目标 TLS 配置 */
	tls?: tls.ConnectionOptions;
}

/**
 * 通过 HTTP CONNECT 代理建立到目标主机的 TLS 隧道。
 * 用于 http2.connect(baseUrl, { createConnection }) 场景（如 Cursor 协议）。
 */
export async function connectProxiedSocket(
	proxyUrlStr: string,
	targetUrlStr: string,
	options?: ConnectProxiedSocketOptions
): Promise<tls.TLSSocket> {
	if (options?.signal?.aborted) {
		throw new ProxyTunnelAbortError('代理隧道已取消');
	}

	const proxyUrl = new URL(proxyUrlStr);
	const targetUrl = new URL(targetUrlStr);

	const useProxySsl = proxyUrl.protocol === 'https:';
	const proxyPort = proxyUrl.port
		? parseInt(proxyUrl.port, 10)
		: useProxySsl
			? 443
			: 80;
	const proxyHost = proxyUrl.hostname;

	const targetPort = targetUrl.port ? parseInt(targetUrl.port, 10) : 443;
	const targetHost = targetUrl.hostname;

	// info 手写 promise 包装（目标 lib 为 ES2022，Promise.withResolvers 不可用）
	let resolve!: (socket: tls.TLSSocket) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<tls.TLSSocket>((res, rej) => {
		resolve = res;
		reject = rej;
	});

	const readyEvent = useProxySsl ? 'secureConnect' : 'connect';
	let tunnelSocket: tls.TLSSocket | undefined;
	let timeout: NodeJS.Timeout | undefined;
	let responseData = '';
	let settled = false;

	const cleanup = (): void => {
		if (timeout) {
			clearTimeout(timeout);
			timeout = undefined;
		}
		options?.signal?.removeEventListener('abort', onAbort);
		rawSocket?.off('error', onRawError);
		rawSocket?.off(readyEvent, onProxyReady);
		rawSocket?.off('data', onProxyData);
		tunnelSocket?.off('secureConnect', onTunnelReady);
		tunnelSocket?.off('error', onTunnelError);
	};
	const destroyInProgress = (): void => {
		tunnelSocket?.destroy();
		rawSocket?.destroy();
	};
	const rejectOnce = (error: Error): void => {
		if (settled) return;
		settled = true;
		cleanup();
		destroyInProgress();
		aiLogger.warn(
			`[proxyCore] 代理隧道失败 ${proxyLogTarget(proxyUrlStr)} -> ${targetHost}:${targetPort}: ${error.message}`
		);
		reject(error);
	};
	const resolveOnce = (socket: tls.TLSSocket): void => {
		if (settled) return;
		settled = true;
		cleanup();
		resolve(socket);
	};
	const onAbort = (): void =>
		rejectOnce(new ProxyTunnelAbortError('代理隧道已取消'));
	const onRawError = (error: Error): void => rejectOnce(error);
	const onTunnelError = (error: Error): void => rejectOnce(error);
	const onTunnelReady = (): void => {
		if (!tunnelSocket) return;
		aiLogger.warn(
			`[proxyCore] 代理隧道已建立 ${proxyLogTarget(proxyUrlStr)} -> ${targetHost}:${targetPort}`
		);
		resolveOnce(tunnelSocket);
	};
	const onProxyData = (chunk: Buffer): void => {
		if (!rawSocket) return;
		responseData += chunk.toString('binary');
		if (!responseData.includes('\r\n\r\n')) return;

		rawSocket.off('data', onProxyData);
		rawSocket.off('error', onRawError);

		const firstLine = responseData.split('\r\n')[0];
		if (!firstLine.includes(' 200 ')) {
			rejectOnce(new ProxyTunnelError(`代理隧道失败: ${firstLine}`));
			return;
		}

		const tlsOptions = options?.tls;
		const newTunnelSocket: tls.TLSSocket = tls.connect({
			...tlsOptions,
			socket: rawSocket,
			servername: tlsOptions?.servername ?? targetHost,
			ALPNProtocols: tlsOptions?.ALPNProtocols ?? ['h2'],
		});
		tunnelSocket = newTunnelSocket;
		newTunnelSocket.once('secureConnect', onTunnelReady);
		newTunnelSocket.once('error', onTunnelError);
	};
	const onProxyReady = (): void => {
		if (!rawSocket) return;
		let connectReq =
			`CONNECT ${targetHost}:${targetPort} HTTP/1.1\r\n` +
			`Host: ${targetHost}:${targetPort}\r\n`;

		// info 代理 basic-auth 凭证注入
		if (proxyUrl.username || proxyUrl.password) {
			const creds = Buffer.from(
				`${decodeURIComponent(proxyUrl.username)}:${decodeURIComponent(proxyUrl.password)}`
			).toString('base64');
			connectReq += `Proxy-Authorization: Basic ${creds}\r\n`;
		}
		connectReq += '\r\n';

		rawSocket.write(connectReq);
		rawSocket.on('data', onProxyData);
	};

	options?.signal?.addEventListener('abort', onAbort, { once: true });
	if (
		options?.timeoutMs !== undefined &&
		Number.isFinite(options.timeoutMs) &&
		options.timeoutMs > 0
	) {
		const timeoutMs = Math.trunc(options.timeoutMs);
		timeout = setTimeout(() => {
			rejectOnce(
				new ProxyTunnelTimeoutError(`代理隧道超时（${timeoutMs}ms）`)
			);
		}, timeoutMs);
		timeout.unref?.();
	}

	const rawSocket = useProxySsl
		? tls.connect({
				host: proxyHost,
				port: proxyPort,
			})
		: net.connect({
				host: proxyHost,
				port: proxyPort,
			});
	rawSocket.once('error', onRawError);
	rawSocket.once(readyEvent, onProxyReady);

	return promise;
}

export { isValidProxyUrl, normalizeProxyUrl };
