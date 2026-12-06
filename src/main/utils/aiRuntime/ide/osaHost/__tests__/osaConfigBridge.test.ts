/**
 * osaConfigBridge 单测：IDE 设置 → OSA config.yaml 生成（54 号设计 §三）
 */

import { buildOsaConfig, osaKeyRefOf } from '../osaConfigBridge';

/** 构造 IDE 设置快照 */
function makeSnapshot(overrides: {
	providers?: Array<{ id: string; displayName?: string; baseURL?: string; apiKey?: string }>;
	entries?: Array<{ id: string; providerId: string; requestName?: string }>;
	defaultModel?: string;
} = {}): Parameters<typeof buildOsaConfig>[0] {
	return {
		defaultModel: overrides.defaultModel,
		models: {
			...(overrides.providers ? { providers: overrides.providers } : {}),
			...(overrides.entries ? { entries: overrides.entries } : {}),
		},
	} as Parameters<typeof buildOsaConfig>[0];
}

describe('osaKeyRefOf', () => {
	it('按 osa 规则把非法字符转下划线并大写', () => {
		expect(osaKeyRefOf('deepseek')).toBe('LLM_KEY_DEEPSEEK');
		expect(osaKeyRefOf('my-provider.1')).toBe('LLM_KEY_MY_PROVIDER_1');
	});
});

describe('buildOsaConfig', () => {
	it('空设置生成仅注释头的空配置（providers 留给 osa 自身引导）', () => {
		const r = buildOsaConfig(makeSnapshot());
		expect(r.yaml).not.toMatch(/base_url/);
		expect(r.yaml).not.toMatch(/api_key_env/);
		expect(r.yaml).not.toMatch(/roles:/);
		expect(Object.keys(r.keyEnv)).toHaveLength(0);
		expect(r.providerModel).toEqual({});
	});

	it('映射 OpenAI 兼容提供商并生成密钥环境变量', () => {
		const r = buildOsaConfig(
			makeSnapshot({
				providers: [{ id: 'deepseek', displayName: '深度求索', baseURL: 'https://api.deepseek.com/v1', apiKey: 'sk-test' }],
				entries: [{ id: 'ds-chat', providerId: 'deepseek', requestName: 'deepseek-chat' }],
			}),
		);
		expect(r.yaml).toContain('deepseek:');
		expect(r.yaml).toContain('base_url: "https://api.deepseek.com/v1"');
		expect(r.yaml).toContain('api_key_env: "LLM_KEY_DEEPSEEK"');
		expect(r.keyEnv.LLM_KEY_DEEPSEEK).toBe('sk-test');
		expect(r.providerModel.deepseek).toBe('deepseek-chat');
	});

	it('跳过未配置 baseURL 的提供商（OAuth/内置平台型）', () => {
		const r = buildOsaConfig(
			makeSnapshot({
				providers: [{ id: 'builtin', apiKey: 'x' }],
				entries: [{ id: 'm', providerId: 'builtin' }],
			}),
		);
		expect(r.yaml).not.toMatch(/builtin/);
		expect(Object.keys(r.keyEnv)).toHaveLength(0);
	});

	it('默认模型映射到 roles.router（提供商已桥接时）', () => {
		const r = buildOsaConfig(
			makeSnapshot({
				defaultModel: 'ds-chat',
				providers: [{ id: 'ds', baseURL: 'https://x/v1', apiKey: 'k' }],
				entries: [{ id: 'ds-chat', providerId: 'ds', requestName: 'deepseek-chat' }],
			}),
		);
		expect(r.yaml).toContain('roles:');
		expect(r.yaml).toContain('provider: ds');
		expect(r.yaml).toContain('model: "deepseek-chat"');
	});

	it('默认模型属于未桥接提供商时不生成 roles 段', () => {
		const r = buildOsaConfig(
			makeSnapshot({
				defaultModel: 'ocp-m',
				providers: [{ id: 'ds', baseURL: 'https://x/v1' }],
				entries: [
					{ id: 'ocp-m', providerId: 'ocp' },
					{ id: 'ds-m', providerId: 'ds' },
				],
			}),
		);
		expect(r.yaml).not.toMatch(/roles:/);
	});

	it('requestName 缺失时回落条目 id 作为模型名', () => {
		const r = buildOsaConfig(
			makeSnapshot({
				providers: [{ id: 'ds', baseURL: 'https://x/v1' }],
				entries: [{ id: 'glm-5', providerId: 'ds' }],
			}),
		);
		expect(r.providerModel.ds).toBe('glm-5');
	});
});
