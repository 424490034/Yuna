/**
 * @jest-environment node
 */
// info openai-responses 端点规范化与 opencode 会话头注入单元测试
// info 覆盖：resolveResponsesBaseUrl 裸域名自动补 /v1；isOpencodeGatewayVendor 判定；buildOpencodeSessionHeaders 会话头生成

import {
	resolveResponsesBaseUrl,
	isOpencodeGatewayVendor,
	buildOpencodeSessionHeaders,
} from '../responsesEndpointCore';

describe('resolveResponsesBaseUrl（openai-responses 端点自动补 /v1）', () => {
	it('裸域名无版本段 → 自动补 /v1', () => {
		expect(resolveResponsesBaseUrl('https://opencode.ai/zen/go')).toBe(
			'https://opencode.ai/zen/go/v1'
		);
	});

	it('已含 /v1 版本段 → 原样保留（去尾部斜杠）', () => {
		expect(resolveResponsesBaseUrl('https://api.openai.com/v1/')).toBe(
			'https://api.openai.com/v1'
		);
	});

	it('已含 /v1beta 等扩展版本段 → 原样保留', () => {
		expect(resolveResponsesBaseUrl('https://example.com/v1beta')).toBe(
			'https://example.com/v1beta'
		);
	});

	it('已显式以 /responses 结尾 → 原样保留（用户自拼完整路径）', () => {
		expect(
			resolveResponsesBaseUrl('https://example.com/api/responses')
		).toBe('https://example.com/api/responses');
	});

	it('纯裸域名 → 自动补 /v1', () => {
		expect(resolveResponsesBaseUrl('https://relay.example.com')).toBe(
			'https://relay.example.com/v1'
		);
	});

	it('路径含其他版本样式（/api/v3）→ 视为已有版本段，原样保留', () => {
		expect(resolveResponsesBaseUrl('https://example.com/api/v3')).toBe(
			'https://example.com/api/v3'
		);
	});

	it('空串 → 原样返回（由调用方回退厂商默认端点）', () => {
		expect(resolveResponsesBaseUrl('')).toBe('');
	});
});

describe('resolveResponsesBaseUrl（codex OAuth 后端豁免补 /v1）', () => {
	it('codex OAuth 标记 + chatgpt 后端固定路径 → 原样保留（补 /v1 会 404）', () => {
		expect(
			resolveResponsesBaseUrl('https://chatgpt.com/backend-api/codex/', {
				oauthProvider: 'codex',
			})
		).toBe('https://chatgpt.com/backend-api/codex');
	});

	it('无 OAuth 标记的同地址 → 保持既有补 /v1 行为', () => {
		expect(
			resolveResponsesBaseUrl('https://chatgpt.com/backend-api/codex')
		).toBe('https://chatgpt.com/backend-api/codex/v1');
	});

	it('codex OAuth 标记但地址为其他形态 → 一律原样保留（不猜测 OAuth 后端路径）', () => {
		expect(
			resolveResponsesBaseUrl('https://relay.example.com', {
				oauthProvider: 'codex',
			})
		).toBe('https://relay.example.com');
	});

	it('非 codex 的 OAuth 标记（claude 等）→ 不豁免，仍走补 /v1 逻辑', () => {
		expect(
			resolveResponsesBaseUrl('https://relay.example.com', {
				oauthProvider: 'claude',
			})
		).toBe('https://relay.example.com/v1');
	});
});

describe('isOpencodeGatewayVendor（opencode Go 网关判定）', () => {
	it('vendor 含 opencode 关键字 → true', () => {
		expect(isOpencodeGatewayVendor('opencode')).toBe(true);
		expect(isOpencodeGatewayVendor('opencode-zen')).toBe(true);
	});

	it('vendor 为 custom 但 baseUrl 命中 opencode.ai → true', () => {
		expect(
			isOpencodeGatewayVendor('custom', 'https://opencode.ai/zen/go/v1')
		).toBe(true);
	});

	it('常规厂商与端点 → false', () => {
		expect(isOpencodeGatewayVendor('openai', 'https://api.openai.com/v1')).toBe(
			false
		);
		expect(isOpencodeGatewayVendor('custom', 'https://api.ai.996day.com/v1')).toBe(
			false
		);
		expect(isOpencodeGatewayVendor(undefined, undefined)).toBe(false);
	});
});

describe('buildOpencodeSessionHeaders（x-opencode-session 注入）', () => {
	it('同一 threadId 生成稳定会话头（ses_ 前缀）', () => {
		const first = buildOpencodeSessionHeaders('thread-1', true);
		const second = buildOpencodeSessionHeaders('thread-1', true);
		expect(first).toEqual(second);
		expect(first['x-opencode-session']).toMatch(/^ses_/);
	});

	it('不同 threadId 生成不同会话头', () => {
		const a = buildOpencodeSessionHeaders('thread-a', true);
		const b = buildOpencodeSessionHeaders('thread-b', true);
		expect(a['x-opencode-session']).not.toBe(b['x-opencode-session']);
	});

	it('threadId 缺省 → 仍生成会话头（模块级稳定 id，请求级会话）', () => {
		const first = buildOpencodeSessionHeaders(undefined, true);
		const second = buildOpencodeSessionHeaders(undefined, true);
		expect(first['x-opencode-session']).toMatch(/^ses_/);
		expect(first).toEqual(second);
	});

	it('非 opencode 网关返回空对象（不注入）', () => {
		expect(buildOpencodeSessionHeaders('t', false)).toEqual({});
	});
});
