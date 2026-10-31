/**
 * 浏览器抓包 MITM 代理（纯服务层）。
 *
 * 提供：
 * - 本地 HTTP/HTTPS 中间人代理：CA 自签发、按域名动态签发叶子证书、CONNECT 隧道解密
 * - 请求/响应体捕获（gzip/br/deflate 解压、超限截断标记）
 * - CA 证书下载端点与导出
 * - 每个完成的代理请求通过 `onCaptured` 回调上报捕获记录（与宿主抓包存储解耦）
 */

import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as http from 'node:http';
import * as https from 'node:https';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import * as tls from 'node:tls';
import * as zlib from 'node:zlib';
import * as forge from 'node-forge';

// 代理默认监听端口
const DEFAULT_PROXY_PORT = 8888;
// CA 私钥文件名
const CA_KEY_FILE = 'ide-capture-ca-key.pem';
// CA 证书文件名
const CA_CERT_FILE = 'ide-capture-ca.pem';
// CA 证书下载路径
const CA_DOWNLOAD_PATH = '/__yuna_capture/ca.pem';
// 单个请求/响应体捕获上限
const MAX_CAPTURE_BODY_BYTES = 2 * 1024 * 1024;
// 叶子证书安全上下文缓存上限
const MAX_CERT_CACHE_SIZE = 300;

// 逐跳头（不应转发给目标站点）
const HOP_BY_HOP_HEADERS = new Set([
	'connection',
	'keep-alive',
	'proxy-authenticate',
	'proxy-authorization',
	'proxy-connection',
	'te',
	'trailer',
	'upgrade',
]);

// 代理状态
export type BrowserCaptureProxyStatus = {
	running: boolean;
	port: number;
	localAddresses: string[];
	primaryAddress: string;
	proxyUrl: string;
	caDownloadUrl: string;
	caCertPath: string;
	caReady: boolean;
	caInstalled: boolean;
	systemProxyEnabled: boolean;
	httpsMitm: boolean;
	startedAt: number | null;
	requestCount: number;
	lastError: string | null;
};

// CA 证书导出结果
export type BrowserCaptureProxyCaExport = {
	fileName: string;
	mimeType: string;
	pem: string;
	path: string;
};

// 代理启动选项：端口与捕获记录回调（未注入回调时上报为 no-op）
export type BrowserCaptureProxyStartOptions = {
	port?: number;
	onCaptured?: (record: CapturedProxyRequest) => void;
};

// 单条代理捕获记录（字段形状与宿主抓包存储的外部请求入参一致）
export type CapturedProxyRequest = {
	method: string;
	url: string;
	status?: number | null;
	requestHeaders?: Record<string, unknown>;
	requestBody?: string | Buffer | null;
	requestBodyTruncated?: boolean;
	responseHeaders?: Record<string, unknown>;
	responseBody?: string | Buffer | null;
	responseBodyTruncated?: boolean;
	responseBodyOmittedReason?: string | null;
	resourceType?: string | null;
	startedAt?: number;
	durationMs?: number | null;
	errorText?: string | null;
};

// 代理转发目标
type ProxyTarget = {
	protocol: 'http:' | 'https:';
	hostname: string;
	port: number;
	hostHeader: string;
	url: URL;
};

// CONNECT 隧道目标
type ConnectTarget = {
	hostname: string;
	port: number;
	hostHeader: string;
};

// 捕获缓冲：分片收集请求/响应体并统计是否截断
type CaptureBuffer = {
	chunks: Buffer[];
	bytes: number;
	truncated: boolean;
};

// 抓包 CA 存储：生成/加载 CA，按域名签发叶子证书并缓存安全上下文
class BrowserCaptureCaStore {
	// CA 私钥
	private caKey: forge.pki.rsa.KeyPair | null = null;
	// CA 证书
	private caCert: forge.pki.Certificate | null = null;
	// 叶子证书复用密钥
	private leafKey: forge.pki.rsa.KeyPair | null = null;
	// 域名 → 安全上下文缓存（LRU 式删除最旧）
	private contextCache = new Map<string, tls.SecureContext>();

	// 证书目录
	get certsDir(): string {
		return path.join(app.getPath('userData'), 'capture-certificates');
	}

	// CA 证书路径
	get caCertPath(): string {
		return path.join(this.certsDir, CA_CERT_FILE);
	}

	// CA 私钥路径
	get caKeyPath(): string {
		return path.join(this.certsDir, CA_KEY_FILE);
	}

	// CA 是否就绪
	isReady(): boolean {
		return this.caKey !== null && this.caCert !== null && existsSync(this.caCertPath);
	}

	// 确保 CA 就绪：优先加载磁盘已有 CA，否则新生成
	ensureReady(): void {
		if (this.caKey && this.caCert) {
			return;
		}
		mkdirSync(this.certsDir, { recursive: true });
		if (existsSync(this.caKeyPath) && existsSync(this.caCertPath)) {
			const keyPem = readFileSync(this.caKeyPath, 'utf8');
			const certPem = readFileSync(this.caCertPath, 'utf8');
			const privateKey = forge.pki.privateKeyFromPem(keyPem);
			this.caKey = {
				privateKey,
				publicKey: forge.pki.setRsaPublicKey(privateKey.n, privateKey.e),
			} as forge.pki.rsa.KeyPair;
			this.caCert = forge.pki.certificateFromPem(certPem);
			return;
		}
		this.generateCa();
	}

	// 读取 CA 证书 PEM
	readCaPem(): string {
		this.ensureReady();
		return readFileSync(this.caCertPath, 'utf8');
	}

	// 获取指定域名的 TLS 安全上下文（带缓存与容量上限）
	getSecureContextForHost(hostname: string): tls.SecureContext {
		this.ensureReady();
		const normalized = hostname.trim().toLowerCase();
		const cached = this.contextCache.get(normalized);
		if (cached) {
			this.contextCache.delete(normalized);
			this.contextCache.set(normalized, cached);
			return cached;
		}
		if (this.contextCache.size >= MAX_CERT_CACHE_SIZE) {
			const oldestKey = this.contextCache.keys().next().value;
			if (oldestKey) {
				this.contextCache.delete(oldestKey);
			}
		}
		const { key, cert } = this.issueLeafCert(normalized);
		const secureContext = tls.createSecureContext({ key, cert });
		this.contextCache.set(normalized, secureContext);
		return secureContext;
	}

	// 生成自签名 CA 并落盘
	private generateCa(): void {
		const keys = forge.pki.rsa.generateKeyPair({ bits: 2048 });
		const cert = forge.pki.createCertificate();
		cert.publicKey = keys.publicKey;
		cert.serialNumber = this.randomSerial();
		const now = new Date();
		cert.validity.notBefore = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
		cert.validity.notAfter = new Date(now.getFullYear() + 10, now.getMonth(), now.getDate());
		const attrs: forge.pki.CertificateField[] = [
			{ shortName: 'CN', value: 'Yuan IDE Local Capture Root' },
			{ shortName: 'O', value: 'Yuan IDE' },
		];
		cert.setSubject(attrs);
		cert.setIssuer(attrs);
		cert.setExtensions([
			{ name: 'basicConstraints', cA: true, critical: true },
			{ name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true },
			{ name: 'subjectKeyIdentifier' },
		]);
		cert.sign(keys.privateKey, forge.md.sha256.create());
		this.caKey = keys;
		this.caCert = cert;
		this.contextCache.clear();
		writeFileSync(this.caKeyPath, forge.pki.privateKeyToPem(keys.privateKey), 'utf8');
		writeFileSync(this.caCertPath, forge.pki.certificateToPem(cert), 'utf8');
	}

	// 获取（或惰性生成）叶子证书复用密钥
	private getLeafKey(): forge.pki.rsa.KeyPair {
		if (!this.leafKey) {
			this.leafKey = forge.pki.rsa.generateKeyPair({ bits: 2048 });
		}
		return this.leafKey;
	}

	// 为指定域名签发叶子证书（含 SAN：IP 或域名）
	private issueLeafCert(hostname: string): { key: string; cert: string } {
		if (!this.caKey || !this.caCert) {
			throw new Error('Capture CA is not initialized.');
		}
		const keys = this.getLeafKey();
		const cert = forge.pki.createCertificate();
		cert.publicKey = keys.publicKey;
		cert.serialNumber = this.randomSerial();
		const now = new Date();
		cert.validity.notBefore = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
		cert.validity.notAfter = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 398);
		cert.setSubject([{ shortName: 'CN', value: hostname }]);
		cert.setIssuer(this.caCert.subject.attributes);
		const altName =
			net.isIP(hostname) > 0
				? { type: 7, ip: hostname }
				: { type: 2, value: hostname };
		cert.setExtensions([
			{ name: 'basicConstraints', cA: false },
			{ name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
			{ name: 'extKeyUsage', serverAuth: true },
			{ name: 'subjectAltName', altNames: [altName] },
		]);
		cert.sign(this.caKey.privateKey, forge.md.sha256.create());
		return {
			key: forge.pki.privateKeyToPem(keys.privateKey),
			cert: forge.pki.certificateToPem(cert),
		};
	}

	// 生成随机证书序列号
	private randomSerial(): string {
		return `01${forge.util.bytesToHex(forge.random.getBytesSync(15))}`;
	}
}

// MITM 代理服务：明文代理 + CONNECT 隧道 TLS 解密 + 捕获上报
class BrowserCaptureMitmProxyService {
	// CA 存储
	private readonly caStore = new BrowserCaptureCaStore();
	// 明文 HTTP 代理服务器
	private server: http.Server | null = null;
	// 接收隧道解密流量的 TLS 内层 HTTP 服务器
	private tlsHttpServer: http.Server | null = null;
	// 跟踪中的 socket 集合（stop 时统一销毁）
	private readonly sockets = new Set<net.Socket>();
	// 隧道 socket → 目标映射
	private readonly tunneledTargets = new WeakMap<net.Socket, ConnectTarget>();
	// 捕获记录回调（未注入时为 no-op）
	private onCaptured?: (record: CapturedProxyRequest) => void;
	// 当前监听端口
	private port = DEFAULT_PROXY_PORT;
	// 启动时间
	private startedAt: number | null = null;
	// 已捕获请求数
	private requestCount = 0;
	// 最近一次错误
	private lastError: string | null = null;
	// CA 已安装提示状态
	private caInstalled = false;
	// 系统代理已开启提示状态
	private systemProxyEnabled = false;

	// 设置 CA 安装状态提示
	setCaInstalledHint(installed: boolean): void {
		this.caInstalled = installed;
	}

	// 设置系统代理开启状态提示
	setSystemProxyEnabledHint(enabled: boolean): void {
		this.systemProxyEnabled = enabled;
	}

	// 获取代理状态
	getStatus(): BrowserCaptureProxyStatus {
		const localAddresses = getLocalIPv4Addresses();
		const primaryAddress = localAddresses[0] ?? '127.0.0.1';
		const port = this.port || DEFAULT_PROXY_PORT;
		const proxyUrl = `http://${primaryAddress}:${port}`;
		return {
			running: Boolean(this.server?.listening),
			port,
			localAddresses,
			primaryAddress,
			proxyUrl,
			caDownloadUrl: `${proxyUrl}${CA_DOWNLOAD_PATH}`,
			caCertPath: this.caStore.caCertPath,
			caReady: this.caStore.isReady(),
			caInstalled: this.caInstalled,
			systemProxyEnabled: this.systemProxyEnabled,
			httpsMitm: true,
			startedAt: this.startedAt,
			requestCount: this.requestCount,
			lastError: this.lastError,
		};
	}

	// 导出 CA 证书
	exportCa(): BrowserCaptureProxyCaExport {
		return {
			fileName: CA_CERT_FILE,
			mimeType: 'application/x-pem-file',
			pem: this.caStore.readCaPem(),
			path: this.caStore.caCertPath,
		};
	}

	// 启动代理：注入端口与捕获回调；同端口复用已监听服务
	async start(opts: BrowserCaptureProxyStartOptions): Promise<BrowserCaptureProxyStatus> {
		const requestedPort = normalizeListenPort(opts.port ?? DEFAULT_PROXY_PORT);
		this.onCaptured = opts.onCaptured;
		this.caStore.ensureReady();
		if (this.server?.listening && this.port === requestedPort) {
			this.lastError = null;
			return this.getStatus();
		}
		if (this.server) {
			await this.stop();
			this.onCaptured = opts.onCaptured;
		}
		this.port = requestedPort;
		this.tlsHttpServer = http.createServer((req, res) => {
			const target = this.tunneledTargets.get(req.socket);
			this.handleProxyRequest(req, res, target ? connectTargetToProxyTarget(req, target) : null);
		});
		this.server = http.createServer((req, res) => {
			this.handleProxyRequest(req, res, null);
		});
		this.server.on('connect', (req, socket, head) => this.handleConnect(req, socket as net.Socket, head));
		this.server.on('connection', (socket) => this.trackSocket(socket));
		this.server.on('error', (error) => {
			this.lastError = error instanceof Error ? error.message : String(error);
		});
		await new Promise<void>((resolve, reject) => {
			const server = this.server;
			if (!server) {
				reject(new Error('Proxy server was not created.'));
				return;
			}
			const onError = (error: Error) => {
				server.off('listening', onListening);
				this.lastError = error.message;
				reject(error);
			};
			const onListening = () => {
				server.off('error', onError);
				this.startedAt = Date.now();
				this.lastError = null;
				resolve();
			};
			server.once('error', onError);
			server.once('listening', onListening);
			server.listen(this.port, '0.0.0.0');
		});
		return this.getStatus();
	}

	// 停止代理：销毁全部 socket 并关闭服务器
	async stop(): Promise<BrowserCaptureProxyStatus> {
		for (const socket of Array.from(this.sockets)) {
			socket.destroy();
		}
		this.sockets.clear();
		const server = this.server;
		const tlsHttpServer = this.tlsHttpServer;
		this.server = null;
		this.tlsHttpServer = null;
		this.startedAt = null;
		if (server?.listening) {
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}
		tlsHttpServer?.close();
		return this.getStatus();
	}

	// 跟踪 socket 生命周期，关闭时移出集合
	private trackSocket(socket: net.Socket): void {
		this.sockets.add(socket);
		socket.on('close', () => {
			this.sockets.delete(socket);
		});
	}

	// 处理 CONNECT 隧道：用 CA 动态签发证书与客户端握手，解密后交给内层 HTTP 服务
	private handleConnect(req: http.IncomingMessage, clientSocket: net.Socket, head: Buffer): void {
		const target = parseConnectTarget(req.url);
		if (!target) {
			clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
			return;
		}
		let secureContext: tls.SecureContext;
		try {
			secureContext = this.caStore.getSecureContextForHost(target.hostname);
		} catch (error) {
			this.lastError = error instanceof Error ? error.message : String(error);
			clientSocket.end('HTTP/1.1 500 Internal Server Error\r\n\r\n');
			return;
		}
		clientSocket.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: Yuan IDE Capture\r\n\r\n');
		const tlsSocket = new tls.TLSSocket(clientSocket, {
			isServer: true,
			secureContext,
		});
		this.trackSocket(tlsSocket);
		this.tunneledTargets.set(tlsSocket, target);
		tlsSocket.on('error', (error) => {
			this.lastError = error instanceof Error ? error.message : String(error);
			tlsSocket.destroy();
		});
		if (head.length > 0) {
			tlsSocket.unshift(head);
		}
		this.tlsHttpServer?.emit('connection', tlsSocket);
	}

	// 处理代理请求：CA 下载短路；其余转发目标站点并捕获请求/响应
	private handleProxyRequest(
		clientReq: http.IncomingMessage,
		clientRes: http.ServerResponse,
		fallbackTarget: ProxyTarget | null
	): void {
		if (isCaDownloadRequest(clientReq.url)) {
			this.serveCaCertificate(clientRes);
			return;
		}
		const target = resolveProxyTarget(clientReq, fallbackTarget);
		if (!target) {
			clientRes.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
			clientRes.end('Yuan proxy could not resolve the target URL.');
			return;
		}
		const onCaptured = this.onCaptured;
		const startedAt = Date.now();
		const method = String(clientReq.method || 'GET').toUpperCase();
		const requestCapture = createCaptureBuffer();
		const upstreamHeaders = buildUpstreamHeaders(clientReq.headers, target.hostHeader);
		// 是否已上报过该请求（防止 end/error 双报）
		let recorded = false;
		const recordCapture = (
			status: number | null,
			responseHeaders: http.IncomingHttpHeaders,
			responseCapture: CaptureBuffer | null,
			errorText: string | null
		) => {
			if (recorded || !onCaptured) {
				return;
			}
			recorded = true;
			const requestBody = finalizeCapturedBody(requestCapture, clientReq.headers);
			const responseBody = responseCapture ? finalizeCapturedBody(responseCapture, responseHeaders) : null;
			this.requestCount += 1;
			onCaptured({
				method,
				url: target.url.toString(),
				status,
				requestHeaders: clientReq.headers,
				requestBody: requestBody?.body ?? null,
				requestBodyTruncated: requestBody?.truncated,
				responseHeaders,
				responseBody: responseBody?.body ?? null,
				responseBodyTruncated: responseBody?.truncated,
				responseBodyOmittedReason: responseBody?.omittedReason ?? null,
				resourceType: 'proxy',
				startedAt,
				durationMs: Date.now() - startedAt,
				errorText,
			});
		};
		clientReq.on('data', (chunk: Buffer) => addCaptureChunk(requestCapture, chunk));
		const transport = target.protocol === 'https:' ? https : http;
		const upstreamReq = transport.request(
			{
				protocol: target.protocol,
				hostname: target.hostname,
				port: target.port,
				method,
				path: `${target.url.pathname}${target.url.search}`,
				headers: upstreamHeaders,
				rejectUnauthorized: false,
			},
			(upstreamRes) => {
				const responseCapture = createCaptureBuffer();
				clientRes.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.statusMessage, upstreamRes.headers);
				upstreamRes.on('data', (chunk: Buffer) => addCaptureChunk(responseCapture, chunk));
				upstreamRes.on('end', () => {
					recordCapture(upstreamRes.statusCode ?? null, upstreamRes.headers, responseCapture, null);
				});
				upstreamRes.on('error', (error) => {
					const message = error instanceof Error ? error.message : String(error);
					this.lastError = message;
					recordCapture(upstreamRes.statusCode ?? null, upstreamRes.headers, responseCapture, message);
					clientRes.destroy();
				});
				upstreamRes.pipe(clientRes);
			}
		);
		upstreamReq.on('error', (error) => {
			const message = error instanceof Error ? error.message : String(error);
			this.lastError = message;
			recordCapture(null, {}, null, message);
			if (!clientRes.headersSent) {
				clientRes.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
				clientRes.end('Yuan proxy upstream request failed.');
			} else {
				clientRes.destroy();
			}
		});
		clientReq.on('error', (error) => {
			this.lastError = error instanceof Error ? error.message : String(error);
			upstreamReq.destroy();
		});
		clientReq.pipe(upstreamReq);
	}

	// 提供 CA 证书下载
	private serveCaCertificate(clientRes: http.ServerResponse): void {
		try {
			const pem = this.caStore.readCaPem();
			clientRes.writeHead(200, {
				'cache-control': 'no-store',
				'content-disposition': `attachment; filename="${CA_CERT_FILE}"`,
				'content-type': 'application/x-pem-file; charset=utf-8',
			});
			clientRes.end(pem);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.lastError = message;
			clientRes.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
			clientRes.end(message);
		}
	}
}

// 代理服务单例
const proxyService = new BrowserCaptureMitmProxyService();

// 获取代理状态
export function getBrowserCaptureProxyStatus(): BrowserCaptureProxyStatus {
	return proxyService.getStatus();
}

// 启动代理（可指定端口与捕获回调）
export async function startBrowserCaptureProxy(
	opts: BrowserCaptureProxyStartOptions
): Promise<BrowserCaptureProxyStatus> {
	return await proxyService.start(opts);
}

// 停止代理
export async function stopBrowserCaptureProxy(): Promise<BrowserCaptureProxyStatus> {
	return await proxyService.stop();
}

// 导出 CA 证书
export function exportBrowserCaptureProxyCa(): BrowserCaptureProxyCaExport {
	return proxyService.exportCa();
}

// 设置 CA 安装状态提示
export function setBrowserCaptureProxyCaInstalled(installed: boolean): void {
	proxyService.setCaInstalledHint(installed);
}

// 设置系统代理开启状态提示
export function setBrowserCaptureProxySystemProxyEnabled(enabled: boolean): void {
	proxyService.setSystemProxyEnabledHint(enabled);
}

// 释放代理资源
export async function disposeBrowserCaptureProxy(): Promise<void> {
	await proxyService.stop();
}

// 规范化监听端口（非法时回退默认端口）
function normalizeListenPort(raw: unknown): number {
	const port = Number(raw);
	return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_PROXY_PORT;
}

// 规范化目标端口（非法时回退指定默认值）
function normalizeTargetPort(raw: unknown, fallback: number): number {
	const port = Number(raw);
	return Number.isInteger(port) && port > 0 && port <= 65535 ? port : fallback;
}

// 收集本机非内部 IPv4 地址
function getLocalIPv4Addresses(): string[] {
	const out: string[] = [];
	for (const entries of Object.values(os.networkInterfaces())) {
		for (const entry of entries ?? []) {
			if (entry.family === 'IPv4' && !entry.internal && entry.address && !out.includes(entry.address)) {
				out.push(entry.address);
			}
		}
	}
	return out;
}

// 解析 CONNECT 请求目标（host:port）
function parseConnectTarget(rawUrl: string | undefined): ConnectTarget | null {
	const raw = String(rawUrl ?? '').trim();
	if (!raw) {
		return null;
	}
	try {
		const parsed = new URL(raw.includes('://') ? raw : `https://${raw}`);
		const hostname = parsed.hostname.trim();
		const port = normalizeTargetPort(parsed.port ? Number(parsed.port) : 443, 443);
		if (!hostname) {
			return null;
		}
		return {
			hostname,
			port,
			hostHeader: formatHostHeader(hostname, port, 'https:'),
		};
	} catch {
		return null;
	}
}

// 将 CONNECT 隧道目标转换为代理转发目标
function connectTargetToProxyTarget(req: http.IncomingMessage, target: ConnectTarget): ProxyTarget {
	const rawPath = String(req.url || '/');
	const url = new URL(rawPath.startsWith('/') ? rawPath : `/${rawPath}`, `https://${target.hostHeader}`);
	return {
		protocol: 'https:',
		hostname: target.hostname,
		port: target.port,
		hostHeader: target.hostHeader,
		url,
	};
}

// 解析代理请求的转发目标（支持绝对 URI 与相对路径 + 回退目标）
function resolveProxyTarget(req: http.IncomingMessage, fallbackTarget: ProxyTarget | null): ProxyTarget | null {
	const rawUrl = String(req.url || '').trim();
	if (!rawUrl) {
		return null;
	}
	try {
		const url =
			/^[a-z][a-z\d+\-.]*:\/\//i.test(rawUrl)
				? new URL(rawUrl)
				: fallbackTarget
					? new URL(rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`, `${fallbackTarget.protocol}//${fallbackTarget.hostHeader}`)
					: new URL(rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`, `http://${String(req.headers.host ?? '')}`);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') {
			return null;
		}
		const hostname = url.hostname.trim();
		if (!hostname) {
			return null;
		}
		const port = normalizeTargetPort(
			url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80,
			url.protocol === 'https:' ? 443 : 80
		);
		return {
			protocol: url.protocol as 'http:' | 'https:',
			hostname,
			port,
			hostHeader: formatHostHeader(hostname, port, url.protocol as 'http:' | 'https:'),
			url,
		};
	} catch {
		return null;
	}
}

// 格式化 Host 头（IPv6 加方括号；默认端口省略）
function formatHostHeader(hostname: string, port: number, protocol: 'http:' | 'https:'): string {
	const host = net.isIP(hostname) === 6 ? `[${hostname}]` : hostname;
	const defaultPort = protocol === 'https:' ? 443 : 80;
	return port === defaultPort ? host : `${host}:${port}`;
}

// 判断是否为 CA 证书下载请求
function isCaDownloadRequest(rawUrl: string | undefined): boolean {
	const raw = String(rawUrl || '').trim();
	if (!raw) {
		return false;
	}
	try {
		const pathname = /^[a-z][a-z\d+\-.]*:\/\//i.test(raw) ? new URL(raw).pathname : new URL(raw, 'http://proxy.local').pathname;
		return pathname === CA_DOWNLOAD_PATH;
	} catch {
		return raw === CA_DOWNLOAD_PATH;
	}
}

// 构建转发请求头：剔除逐跳头、重写 Host、追加 via 标记
function buildUpstreamHeaders(headers: http.IncomingHttpHeaders, hostHeader: string): http.OutgoingHttpHeaders {
	const out: http.OutgoingHttpHeaders = {};
	for (const [name, value] of Object.entries(headers)) {
		const lower = name.toLowerCase();
		if (!value || HOP_BY_HOP_HEADERS.has(lower)) {
			continue;
		}
		out[name] = value;
	}
	out.host = hostHeader;
	out.via = appendHeaderValue(headers.via, 'Yuan IDE Capture');
	return out;
}

// 追加多值 header（数组合并 / 字符串拼接）
function appendHeaderValue(existing: string | string[] | undefined, value: string): string {
	if (Array.isArray(existing)) {
		return [...existing, value].join(', ');
	}
	return existing ? `${existing}, ${value}` : value;
}

// 创建捕获缓冲
function createCaptureBuffer(): CaptureBuffer {
	return {
		chunks: [],
		bytes: 0,
		truncated: false,
	};
}

// 追加数据块到捕获缓冲，超过上限时截断
function addCaptureChunk(capture: CaptureBuffer, chunk: Buffer): void {
	if (capture.bytes >= MAX_CAPTURE_BODY_BYTES) {
		capture.truncated = true;
		return;
	}
	const remaining = MAX_CAPTURE_BODY_BYTES - capture.bytes;
	if (chunk.length <= remaining) {
		capture.chunks.push(Buffer.from(chunk));
		capture.bytes += chunk.length;
		return;
	}
	capture.chunks.push(Buffer.from(chunk.subarray(0, remaining)));
	capture.bytes += remaining;
	capture.truncated = true;
}

// 终结捕获体：拼接分片并按 content-encoding 解压（br/gzip/deflate）
function finalizeCapturedBody(
	capture: CaptureBuffer,
	headers: http.IncomingHttpHeaders
): { body: Buffer | string | null; truncated: boolean; omittedReason: string | null } {
	if (capture.chunks.length <= 0) {
		return { body: null, truncated: false, omittedReason: null };
	}
	if (capture.truncated) {
		return {
			body: Buffer.concat([...capture.chunks, Buffer.from('\n[TRUNCATED]')]),
			truncated: true,
			omittedReason: 'body-too-large',
		};
	}
	const body = Buffer.concat(capture.chunks);
	const encoding = headerValue(headers['content-encoding']).toLowerCase();
	if (!encoding || encoding === 'identity') {
		return { body, truncated: false, omittedReason: null };
	}
	try {
		if (encoding.includes('br')) {
			return { body: zlib.brotliDecompressSync(body), truncated: false, omittedReason: null };
		}
		if (encoding.includes('gzip')) {
			return { body: zlib.gunzipSync(body), truncated: false, omittedReason: null };
		}
		if (encoding.includes('deflate')) {
			return { body: zlib.inflateSync(body), truncated: false, omittedReason: null };
		}
		return { body, truncated: false, omittedReason: null };
	} catch {
		return { body: null, truncated: false, omittedReason: 'decode-failed' };
	}
}

// header 值统一为字符串（数组用逗号拼接）
function headerValue(value: string | string[] | undefined): string {
	if (Array.isArray(value)) {
		return value.join(', ');
	}
	return value ?? '';
}
