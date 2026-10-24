/**
 * @jest-environment node
 */
// info gatewayRoutingCore 单元测试 — service_tier 透传 / OpenRouter 路由字段 / store 检测
// info 覆盖：service tier 家族判定；OpenRouter host 判定与路由字段；store 支持 URL 检测

import {
	resolveServiceTierFamily,
	applyGatewayRoutingParams,
	supportsStoreParam,
} from '../gatewayRoutingCore';

describe('resolveServiceTierFamily（service tier 家族判定）', () => {
	it('OpenAI 系 api（completions/responses/codex）→ openai 家族', () => {
		expect(resolveServiceTierFamily('openai-responses', 'gpt-6-luna')).toBe('openai');
		expect(resolveServiceTierFamily('openai-completions', 'o3-mini')).toBe('openai');
	});

	it('anthropic-messages → anthropic 家族', () => {
		expect(resolveServiceTierFamily('anthropic-messages', 'claude-sonnet-4-7')).toBe('anthropic');
	});

	it('google 系 → google 家族', () => {
		expect(resolveServiceTierFamily('google-gemini', 'gemini-3-pro')).toBe('google');
	});

	it('未知 api → undefined（无 tier 控制面）', () => {
		expect(resolveServiceTierFamily('unknown-api', 'x')).toBeUndefined();
	});
});

describe('applyGatewayRoutingParams（OpenRouter 路由字段）', () => {
	it('OpenRouter host + 路由偏好 → 顶层 provider 字段生效', () => {
		const body: Record<string, unknown> = {};
		applyGatewayRoutingParams(body, {
			isOpenRouterHost: true,
			openRouterRouting: { order: ['deepseek'] },
		});
		expect(body.provider).toEqual({ order: ['deepseek'] });
	});

	it('非 OpenRouter host → 不注入路由字段', () => {
		const body: Record<string, unknown> = {};
		applyGatewayRoutingParams(body, {
			isOpenRouterHost: false,
			openRouterRouting: { order: ['deepseek'] },
		});
		expect(body).not.toHaveProperty('provider');
	});

	it('OpenRouter host + 会话 id → session_id 粘性路由字段', () => {
		const body: Record<string, unknown> = {};
		applyGatewayRoutingParams(body, { isOpenRouterHost: true }, 'sess-1');
		expect(body.session_id).toBe('sess-1');
	});

	it('非 OpenRouter host → 不注入 session_id', () => {
		const body: Record<string, unknown> = {};
		applyGatewayRoutingParams(body, { isOpenRouterHost: false }, 'sess-1');
		expect(body).not.toHaveProperty('session_id');
	});
});

describe('supportsStoreParam（store 字段 URL 检测）', () => {
	it('官方/主流网关 → 支持 store', () => {
		expect(supportsStoreParam('https://api.openai.com/v1')).toBe(true);
		expect(supportsStoreParam('https://openrouter.ai/api/v1')).toBe(true);
	});

	it('本地推理后端（ollama/lmstudio/vllm 裸端口）→ 不支持 store（转发上游未知）', () => {
		expect(supportsStoreParam('http://localhost:11434/v1')).toBe(false);
		expect(supportsStoreParam('http://127.0.0.1:1234/v1')).toBe(false);
	});

	it('无法解析的地址 → 保守支持（不破坏既有行为）', () => {
		expect(supportsStoreParam('')).toBe(true);
	});
});
