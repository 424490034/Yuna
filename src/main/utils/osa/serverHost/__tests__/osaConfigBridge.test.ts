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
	it('空设置输出上游全量模板基底（roles/computer 等段保证 OSA UI 不崩）', () => {
		const r = buildOsaConfig(makeSnapshot());
		// info 模板基底段齐全（实机验证：缺 roles 段会让 OSA 引导页读 roles.router 崩溃）
		expect(r.yaml).toContain('roles:');
		expect(r.yaml).toContain('router:');
		expect(r.yaml).toContain('computer:');
		expect(r.yaml).toContain('limits:');
		// info providers 保留模板默认（deepseek 引用 DEEPSEEK_API_KEY 环境变量）
		expect(r.yaml).toContain('base_url: https://api.deepseek.com');
		expect(Object.keys(r.keyEnv)).toHaveLength(0);
		expect(r.providerModel).toEqual({});
	});

	it('映射 OpenAI 兼容提供商并生成密钥环境变量（providers 段整体替换）', () => {
		const r = buildOsaConfig(
			makeSnapshot({
				providers: [{ id: 'deepseek', displayName: '深度求索', baseURL: 'https://api.deepseek.com/v1', apiKey: 'sk-test' }],
				entries: [{ id: 'ds-chat', providerId: 'deepseek', requestName: 'deepseek-chat' }],
			}),
		);
		expect(r.yaml).toContain('base_url: "https://api.deepseek.com/v1"');
		expect(r.yaml).toContain('api_key_env: "LLM_KEY_DEEPSEEK"');
		expect(r.keyEnv.LLM_KEY_DEEPSEEK).toBe('sk-test');
		expect(r.providerModel.deepseek).toBe('deepseek-chat');
		// info 模板其他段保留
		expect(r.yaml).toContain('roles:');
		expect(r.yaml).toContain('computer:');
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

	it('默认模型映射到 roles 四角色（提供商已桥接时）', () => {
		const r = buildOsaConfig(
			makeSnapshot({
				defaultModel: 'ds-chat',
				providers: [{ id: 'ds', baseURL: 'https://x/v1', apiKey: 'k' }],
				entries: [{ id: 'ds-chat', providerId: 'ds', requestName: 'deepseek-chat' }],
			}),
		);
		expect(r.yaml).toContain('router:   {provider: ds, model: "deepseek-chat"}');
		expect(r.yaml).toContain('worker:   {provider: ds, model: "deepseek-chat"}');
		expect(r.yaml).toContain('reviewer: {provider: ds, model: "deepseek-chat"}');
		expect(r.yaml).toContain('filter:   {provider: ds, model: "deepseek-chat"}');
	});

	it('默认模型属于未桥接提供商时 roles 回落到第一个桥接提供商（providers 已替换，模板引用不可留存）', () => {
		const r = buildOsaConfig(
			makeSnapshot({
				defaultModel: 'ocp-m',
				providers: [{ id: 'ds', baseURL: 'https://x/v1', apiKey: 'k' }],
				entries: [
					{ id: 'ocp-m', providerId: 'ocp' },
					{ id: 'ds-m', providerId: 'ds', requestName: 'ds-model' },
				],
			}),
		);
		// info providers 段已整体替换、模板的 deepseek 已不存在，roles 必须指向仍存在的桥接提供商
		expect(r.yaml).toContain('router:   {provider: ds, model: "ds-model"}');
		expect(r.yaml).toMatch(/roles:\n {2}router:\s+\{provider: ds/);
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

	it('osaExcludedProviders 排除表：被排除账户不投影、不预取密钥、默认模型回落', () => {
		// 快照 provider id 是 ocp-<uuid> 形态；排除表按账户 id（剥前缀）匹配
		const snap = makeSnapshot({
			defaultModel: 'ds-chat',
			providers: [
				{ id: 'ocp-abc', baseURL: 'https://a/v1', apiKey: 'ka' },
				{ id: 'ocp-def', baseURL: 'https://d/v1', apiKey: 'kd' },
			],
			entries: [
				{ id: 'ds-chat', providerId: 'ocp-abc', requestName: 'model-a' },
				{ id: 'm2', providerId: 'ocp-def', requestName: 'model-d' },
			],
		})!;
		snap.osaExcludedProviders = ['abc'];
		const r = buildOsaConfig(snap);
		expect(r.yaml).not.toContain('https://a/v1');
		expect(r.yaml).toContain('https://d/v1');
		expect(r.keyEnv.LLM_KEY_OCP_ABC).toBeUndefined();
		expect(r.keyEnv.LLM_KEY_OCP_DEF).toBe('kd');
		// 默认模型属于被排除账户：roles 回落到仍在桥接的提供商
		expect(r.yaml).toContain('router:   {provider: ocp-def, model: "model-d"}');
	});
});
