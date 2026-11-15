/** @jest-environment node */

/**
 * guardedFetch 测试 — 重定向每一跳 DNS 校验、上限 5 跳与跨域敏感头剥离。
 */

import { createServer } from 'node:http';
import { guardedFetch } from '../guardedFetch';

/** 公网 DNS（redirect.example 解析到私网） */
const LOOKUP = async (hostname: string) =>
	hostname === 'redirect.example'
		? [{ address: '10.0.0.5' }]
		: [{ address: '93.184.216.34' }];

/** 构造重定向响应 */
function redirectResponse(location: string, status = 307): Response {
	return {
		status,
		headers: new Headers({ location }),
		body: null,
	} as unknown as Response;
}

/** 构造成功响应 */
function okResponse(): Response {
	return {
		status: 200,
		headers: new Headers(),
		body: null,
	} as unknown as Response;
}

describe('guardedFetch', () => {
	it('重定向目标 DNS 解析到私网时拒绝，不再发第二跳', async () => {
		const calls: string[] = [];
		const fetchImpl = jest.fn(async (input: string | URL) => {
			calls.push(String(input));
			return redirectResponse('https://redirect.example/x');
		}) as unknown as typeof globalThis.fetch;
		const response = await guardedFetch({
			url: 'https://upload.example/api',
			init: { method: 'GET' },
			fetchImpl,
			lookupFn: LOOKUP,
		});
		expect(response).toBeNull();
		expect(calls).toHaveLength(1);
	});

	it('重定向最多 5 跳，超过后返回 null', async () => {
		let count = 0;
		const fetchImpl = jest.fn(async () => {
			count += 1;
			return redirectResponse(`?n=${count + 1}`);
		}) as unknown as typeof globalThis.fetch;
		const response = await guardedFetch({
			url: 'https://upload.example/api',
			init: { method: 'GET' },
			fetchImpl,
			lookupFn: LOOKUP,
		});
		expect(response).toBeNull();
		expect(fetchImpl).toHaveBeenCalledTimes(6);
	});

	it('跨域重定向仅保留安全头白名单，同域保留认证头', async () => {
		const seen: Array<{ url: string; headers: Headers }> = [];
		const fetchImpl = jest.fn(async (input: string | URL, init?: RequestInit) => {
			seen.push({ url: String(input), headers: new Headers(init?.headers) });
			return seen.length === 1
				? redirectResponse('https://other.example/upload', 307)
				: okResponse();
		}) as unknown as typeof globalThis.fetch;
		const response = await guardedFetch({
			url: 'https://upload.example/api',
			init: {
				method: 'POST',
				headers: {
					Authorization: 'Bearer secret',
					Cookie: 'sid=abc',
					'X-Api-Key': 'key-1',
					'X-Auth-Token': 'token-1',
					'Content-Type': 'application/octet-stream',
					Accept: 'application/json',
					'User-Agent': 'yuan-platform',
				},
			},
			fetchImpl,
			lookupFn: LOOKUP,
		});
		expect(response?.status).toBe(200);
		expect(seen[0]?.headers.get('authorization')).toBe('Bearer secret');
		expect(seen[0]?.headers.get('cookie')).toBe('sid=abc');
		expect(seen[1]?.url).toBe('https://other.example/upload');
		// info 跨域只保留安全头，认证/会话/自定义凭据头一律不携带
		expect(seen[1]?.headers.get('content-type')).toBe('application/octet-stream');
		expect(seen[1]?.headers.get('accept')).toBe('application/json');
		expect(seen[1]?.headers.get('user-agent')).toBe('yuan-platform');
		expect(seen[1]?.headers.get('authorization')).toBeNull();
		expect(seen[1]?.headers.get('cookie')).toBeNull();
		expect(seen[1]?.headers.get('x-api-key')).toBeNull();
		expect(seen[1]?.headers.get('x-auth-token')).toBeNull();
	});

	it('同域重定向保留认证头', async () => {
		const seen: Array<Headers> = [];
		const fetchImpl = jest.fn(async (_input: string | URL, init?: RequestInit) => {
			seen.push(new Headers(init?.headers));
			return seen.length === 1 ? redirectResponse('/next', 307) : okResponse();
		}) as unknown as typeof globalThis.fetch;
		await guardedFetch({
			url: 'https://upload.example/api',
			init: { method: 'POST', headers: { Authorization: 'Bearer secret' } },
			fetchImpl,
			lookupFn: LOOKUP,
		});
		expect(seen[1]?.get('authorization')).toBe('Bearer secret');
	});

	it('全局 fetch 经固定 lookup 连接域名端点并返回 200', async () => {
		/** 本地回环测试服务器（模拟域名端点真实解析结果） */
		const server = createServer((_request, response) => {
			response.writeHead(200, { 'content-type': 'text/plain' });
			response.end('pinned-ok');
		});
		await new Promise<void>((resolve) => {
			server.listen(0, '127.0.0.1', resolve);
		});
		const address = server.address();
		if (!address || typeof address === 'string') {
			throw new Error('本地测试服务器未获得端口');
		}
		try {
			// info 域名无法真实解析，lookupFn 固定为回环地址，由 pinned dispatcher 复用校验结果
			const response = await guardedFetch({
				url: `http://pinned-fetch.test:${address.port}/upload`,
				init: { method: 'GET' },
				fetchImpl: globalThis.fetch,
				lookupFn: async () => [{ address: '127.0.0.1' }],
			});
			expect(response?.status).toBe(200);
			await expect(response?.text()).resolves.toBe('pinned-ok');
		} finally {
			await new Promise<void>((resolve, reject) => {
				server.close((error) => (error ? reject(error) : resolve()));
			});
		}
	});
});
