/**
 * guardedFetch 测试 — 重定向每一跳 DNS 校验、上限 5 跳与跨域敏感头剥离。
 */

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

	it('跨域重定向剥离 Authorization，同域保留', async () => {
		const seen: Array<{ url: string; authorization?: string }> = [];
		const fetchImpl = jest.fn(async (input: string | URL, init?: RequestInit) => {
			const headers = new Headers(init?.headers);
			seen.push({ url: String(input), authorization: headers.get('authorization') ?? undefined });
			return seen.length === 1
				? redirectResponse('https://other.example/upload', 308)
				: okResponse();
		}) as unknown as typeof globalThis.fetch;
		const response = await guardedFetch({
			url: 'https://upload.example/api',
			init: { method: 'POST', headers: { Authorization: 'Bearer secret' } },
			fetchImpl,
			lookupFn: LOOKUP,
		});
		expect(response?.status).toBe(200);
		expect(seen[0]).toMatchObject({ authorization: 'Bearer secret' });
		expect(seen[1]).toMatchObject({ url: 'https://other.example/upload' });
		expect(seen[1]?.authorization).toBeUndefined();
	});
});
