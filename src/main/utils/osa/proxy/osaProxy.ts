/**
 * osaProxy — osa-server 反向代理（54 号设计 §二 nodeServer 代理层）
 *
 * 职责：
 * 1. HTTP：把 express app 上的 `/osa/*` 请求转发到 `127.0.0.1:<port>`（osa-server）。
 * 2. WebSocket：把升级请求 `/osa/ws`（含 `/osa/api/bots/:id/computer/vnc`）透传。
 *
 * 端口来自 osaServerHost（懒启动：首个请求到达时确保 osa-server 已起）。
 * 不引入 http-proxy 依赖：手写转发（Node 原生 http.request），保持依赖面最小。
 */

import http from 'node:http';

import type { Express, Request, Response } from 'express';

import { ensureOsaServer, osaServerPort } from '../serverHost/osaServerHost';
import { getOrCreateSuperAgentService } from '../../superAgent/SuperAgentServiceRuntime';

/** 代理命中前缀（与渲染层 OSA_BASE 一致） */
const PROXY_PREFIX = '/osa';

/**
 * 判断请求是否 osa 代理目标。
 * @param url 原始 url
 * @returns 是否命中
 */
export function isOsaProxyPath(url: string | undefined): boolean {
	return url === PROXY_PREFIX || (url?.startsWith(`${PROXY_PREFIX}/`) ?? false);
}

/**
 * 去掉 /osa 前缀后的上游路径。
 * @param url 原始 url
 * @returns 上游路径（含 query）
 */
function upstreamPathOf(url: string): string {
	const rest = url.slice(PROXY_PREFIX.length);
	return rest.startsWith('/') ? rest : `/${rest}`;
}

/**
 * 注册 osa 反向代理的 HTTP 转发（中间件阶段调用，须在 vite 兜底反代之前保证前缀优先命中）。
 * @param app express 实例
 */
export function registerOsaProxyRoutes(app: Express): void {
	app.all(`${PROXY_PREFIX}/*`, (req: Request, res: Response) => {
		void proxyOnce(req, res);
	});
	app.use(PROXY_PREFIX, (_req: Request, res: Response) => {
		res.status(404).json({ detail: 'osa proxy target missing' });
	});
}

/**
 * 注册 osa 反向代理的 WS 升级透传（http server 创建后调用）。
 * @param server http server
 */
export function registerOsaProxyUpgrade(server: import('node:http').Server): void {
	// info WS 升级：/osa/ws 与 /osa/api/bots/*/computer/vnc 全部透传
	server.on('upgrade', (req, socket, _head) => {
		const url = req.url ?? '';
		if (!isOsaProxyPath(url)) {
			return;
		}
		const port = osaServerPort();
		if (!port) {
			socket.destroy();
			return;
		}
		// info osa-server 的 same_origin 检查比对 Origin 与 Host 头；页面 Origin 是 nodeServer/vite 的
		// info 端口，直接透传会被判跨域拒绝（WS 一直 CONNECTING、发送按钮失效）。改写 Origin 与
		// info Host 一致后上游视为同域（反代是 osa 部署形态的标准用法，语义等同浏览器直连）。
		const headers: Record<string, string | string[] | undefined> = {
			...req.headers,
			host: `127.0.0.1:${port}`,
		};
		const hostToken = getOrCreateSuperAgentService().getHostToken();
		if (hostToken) {
			headers['x-yuna-host-token'] = hostToken;
		}
		if (headers.origin) {
			headers.origin = `http://127.0.0.1:${port}`;
		}
		const upstream = http.request({
			host: '127.0.0.1',
			port,
			method: req.method,
			path: upstreamPathOf(url),
			headers,
		});
		// info 上游不可达/重置时直接断开下游 socket，避免未处理 error 事件崩溃主进程
		upstream.on('error', () => socket.destroy());
		upstream.end();
		upstream.on('upgrade', (upRes, upSocket, _upHead) => {
			const lines = [
				`HTTP/1.1 101 Switching Protocols`,
				...Object.entries(upRes.headers).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`),
				'',
				'',
			];
			socket.write(lines.join('\r\n'));
			upSocket.pipe(socket);
			socket.pipe(upSocket);
			socket.on('error', () => upSocket.destroy());
			upSocket.on('error', () => socket.destroy());
		});
		upstream.on('response', (upRes) => {
			// info 上游拒绝升级：原样回写状态与头后断开
			const lines = [`HTTP/1.1 ${upRes.statusCode} ${upRes.statusMessage}`, ...Object.entries(upRes.headers).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`), '', ''];
			socket.write(lines.join('\r\n'));
			socket.destroy();
		});
		socket.on('error', () => upstream.destroy());
	});
}

/**
 * 单次 HTTP 转发：懒确保 osa-server 已启动后按原方法/头/体转发。
 * @param req 入站请求
 * @param res 出站响应
 */
async function proxyOnce(req: Request, res: Response): Promise<void> {
	const port = osaServerPort() ?? (await ensureOsaServer());
	if (!port) {
		res.status(503).json({ detail: 'osa-server 未启动（先构建 rust/ide 的 osa crate）' });
		return;
	}
	// info 同 WS：HTTP 写请求也过 osa 的 same_origin 检查（POST/PUT/PATCH/DELETE），Origin 需与 Host 一致
	const headers: Record<string, unknown> = { ...req.headers, host: `127.0.0.1:${port}` };
	const hostToken = getOrCreateSuperAgentService().getHostToken();
	if (hostToken) {
		headers['x-yuna-host-token'] = hostToken;
	}
	if (headers.origin) {
		headers.origin = `http://127.0.0.1:${port}`;
	}
	// info 本代理注册在 express.json() 之后（nodeServer/index.ts），带 body 的请求流已被 body parser
	//      消费，req.pipe() 只能转出空流，上游等不到 content-length 的字节数会一直挂起（PUT/POST 全挂）。
	//      只对 JSON 请求用解析好的 req.body 重新序列化转发；其他类型（文件上传的 text/plain、
	//      application/octet-stream 等）body parser 不消费，必须原样流转发，否则上传内容会变成 "{}"。
	const contentType = String(req.headers['content-type'] ?? '');
	const jsonBody =
		['POST', 'PUT', 'PATCH'].includes(req.method ?? '') &&
		contentType.includes('application/json') &&
		req.body !== undefined &&
		req.body !== null;
	if (jsonBody) {
		const text = Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
		headers['content-length'] = String(text.length);
		// info 原请求的 transfer-encoding/encoding 头与重序列化后的体不再对应，一并去掉避免上游误判
		delete headers['transfer-encoding'];
		const upstreamReq = http.request(
			{
				host: '127.0.0.1',
				port,
				method: req.method,
				path: upstreamPathOf(req.originalUrl ?? req.url ?? '/'),
				headers: headers as import('node:http').OutgoingHttpHeaders,
			},
			(upRes) => {
				res.writeHead(upRes.statusCode ?? 502, upRes.headers);
				upRes.pipe(res);
			},
		);
		upstreamReq.on('error', (err) => {
			if (!res.headersSent) {
				res.status(502).json({ detail: `osa-server 不可达：${String(err)}` });
			} else {
				res.end();
			}
		});
		upstreamReq.end(text);
		return;
	}
	const upstreamReq = http.request(
		{
			host: '127.0.0.1',
			port,
			method: req.method,
			path: upstreamPathOf(req.originalUrl ?? req.url ?? '/'),
			headers: headers as import('node:http').OutgoingHttpHeaders,
		},
		(upRes) => {
			res.writeHead(upRes.statusCode ?? 502, upRes.headers);
			upRes.pipe(res);
		},
	);
	upstreamReq.on('error', (err) => {
		if (!res.headersSent) {
			res.status(502).json({ detail: `osa-server 不可达：${String(err)}` });
		} else {
			res.end();
		}
	});
	req.pipe(upstreamReq);
}
