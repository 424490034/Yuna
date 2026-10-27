// info idePlatformModelResolver 纯函数单测：复合 id 拆分 / 触发条件 / 账户解析与兜底 / ocm- 条目 id 解析
import {
	resolveIdeModelFromPlatformAccounts,
	shouldResolveViaPlatformAccount,
	splitPlatformModelRef,
	type PlatformAccountLike,
} from '../idePlatformModelResolver';

/** 构造缓存账户 */
function makeAccount(overrides: Partial<PlatformAccountLike>): PlatformAccountLike {
	return {
		id: 'custom-abc12345',
		vendorId: 'custom',
		baseUrl: 'https://api.example.com/v1',
		apiProtocol: 'openai-completions',
		apiKey: 'sk-test',
		runtimeKey: 'custom-abc12345',
		...overrides,
	};
}

describe('splitPlatformModelRef', () => {
	it('拆分标准 providerKey/modelId 复合 id', () => {
		expect(splitPlatformModelRef('zai/glm-5.2')).toEqual({
			providerKey: 'zai',
			modelId: 'glm-5.2',
		});
	});

	it('无斜杠或格式非法时返回 null', () => {
		expect(splitPlatformModelRef('glm-5.2')).toBeNull();
		expect(splitPlatformModelRef('zai/')).toBeNull();
		expect(splitPlatformModelRef('/glm-5.2')).toBeNull();
	});
});

describe('shouldResolveViaPlatformAccount', () => {
	it('迁移条目始终走平台账户', () => {
		expect(
			shouldResolveViaPlatformAccount({
				entry: { requestName: 'deepseek-chat' },
				provider: { providerId: 'p1', apiKey: 'sk-local', migratedToAccountId: 'custom-m-1' },
			}),
		).toBe(true);
	});

	it('本地 provider 缺失或无 key 时走平台账户', () => {
		expect(
			shouldResolveViaPlatformAccount({ entry: { requestName: 'x' }, provider: null }),
		).toBe(true);
		expect(
			shouldResolveViaPlatformAccount({
				entry: { requestName: 'x' },
				provider: { providerId: 'p1' },
			}),
		).toBe(true);
	});

	it('桥接前缀（ocp-/oc-）走平台账户', () => {
		expect(
			shouldResolveViaPlatformAccount({
				entry: { requestName: 'zai/glm' },
				provider: { providerId: 'ocp-zai', apiKey: 'sk' },
			}),
		).toBe(true);
		expect(
			shouldResolveViaPlatformAccount({
				entry: { requestName: 'zai/glm' },
				provider: { providerId: 'oc-zai', apiKey: 'sk' },
			}),
		).toBe(true);
	});

	it('已配置 key 的纯本地 provider 不走平台账户', () => {
		expect(
			shouldResolveViaPlatformAccount({
				entry: { requestName: 'glm' },
				provider: { providerId: 'local-1', apiKey: 'sk-local' },
			}),
		).toBe(false);
	});
});

describe('resolveIdeModelFromPlatformAccounts', () => {
	it('按账户 id 精确匹配桥接条目并剥离前缀', () => {
		const result = resolveIdeModelFromPlatformAccounts(
			{
				entry: { requestName: 'custom-abc12345/model-x' },
				provider: { providerId: 'ocp-custom-abc12345' },
			},
			[makeAccount({})],
		);
		expect(result).toEqual(
			expect.objectContaining({
				accountId: 'custom-abc12345',
				modelId: 'model-x',
				modelRef: 'custom-abc12345/model-x',
				apiKey: 'sk-test',
			}),
		);
	});

	it('按运行时 key 匹配（如 minimax-portal-cn → minimax-portal），providerKey 口径对齐主路径', () => {
		const result = resolveIdeModelFromPlatformAccounts(
			{
				entry: { requestName: 'minimax-portal/MiniMax-M3' },
				provider: { providerId: 'ocp-minimax-portal-cn-1a2b3c4d' },
			},
			[makeAccount({ id: 'minimax-portal-cn-1a2b3c4d', vendorId: 'minimax-portal-cn', runtimeKey: 'minimax-portal' })],
		);
		expect(result?.accountId).toBe('minimax-portal-cn-1a2b3c4d');
		expect(result?.modelId).toBe('MiniMax-M3');
		expect(result?.providerKey).toBe('minimax-portal');
		expect(result?.modelRef).toBe('minimax-portal/MiniMax-M3');
	});

	it('迁移条目按迁移目标账户解析（requestName 为裸模型 id）', () => {
		const result = resolveIdeModelFromPlatformAccounts(
			{
				entry: { requestName: 'deepseek-chat' },
				provider: { providerId: 'local-1', apiKey: 'sk-local', migratedToAccountId: 'custom-m-9' },
			},
			[makeAccount({ id: 'custom-m-9', apiKey: 'sk-migrated' })],
		);
		expect(result?.modelId).toBe('deepseek-chat');
		expect(result?.apiKey).toBe('sk-migrated');
	});

	it('账户缺失或无 key 时返回 null（回退本地解析）', () => {
		expect(
			resolveIdeModelFromPlatformAccounts(
				{ entry: { requestName: 'zai/glm' }, provider: { providerId: 'ocp-zai' } },
				[],
			),
		).toBeNull();
		expect(
			resolveIdeModelFromPlatformAccounts(
				{ entry: { requestName: 'zai/glm' }, provider: { providerId: 'ocp-zai' } },
				[makeAccount({ apiKey: '' })],
			),
		).toBeNull();
	});

	it('已配置 key 的纯本地条目直接返回 null', () => {
		expect(
			resolveIdeModelFromPlatformAccounts(
				{
					entry: { requestName: 'glm' },
					provider: { providerId: 'local-1', apiKey: 'sk-local' },
				},
				[makeAccount({})],
			),
		).toBeNull();
	});

	it('账户配置 anthropicApiVersion 时透传到解析产出', () => {
		const result = resolveIdeModelFromPlatformAccounts(
			{
				entry: { requestName: 'custom-abc12345/model-x' },
				provider: { providerId: 'ocp-custom-abc12345' },
			},
			[makeAccount({ anthropicApiVersion: '2026-10-21' })],
		);
		expect(result?.anthropicApiVersion).toBe('2026-10-21');
	});

	it('账户未配置 anthropicApiVersion 时产出不含该字段', () => {
		const result = resolveIdeModelFromPlatformAccounts(
			{
				entry: { requestName: 'custom-abc12345/model-x' },
				provider: { providerId: 'ocp-custom-abc12345' },
			},
			[makeAccount({})],
		);
		expect(result?.anthropicApiVersion).toBeUndefined();
	});
});

describe('resolveIdeModelFromPlatformAccounts — ocm- 条目 id 解析', () => {
	it('ocm-<accountKey>-<requestName> 按账户 id 最长前缀定位账户', () => {
		const result = resolveIdeModelFromPlatformAccounts(
			{
				entry: { id: 'ocm-custom-abc12345-model-x', requestName: 'model-x' },
				provider: { providerId: 'ocp-custom-abc12345' },
			},
			[makeAccount({})],
		);
		expect(result).toEqual(
			expect.objectContaining({
				accountId: 'custom-abc12345',
				modelId: 'model-x',
				modelRef: 'custom-abc12345/model-x',
				apiKey: 'sk-test',
			}),
		);
	});

	it('requestName 含 - 时按运行时 key 最长匹配不被误切', () => {
		const result = resolveIdeModelFromPlatformAccounts(
			{
				entry: { id: 'ocm-minimax-portal-cn-1a2b3c4d-MiniMax-M3', requestName: 'MiniMax-M3' },
				provider: { providerId: 'ocp-minimax-portal-cn-1a2b3c4d' },
			},
			[
				makeAccount({ id: 'minimax-portal-cn-1a2b3c4d', runtimeKey: 'minimax-portal' }),
			],
		);
		expect(result?.accountId).toBe('minimax-portal-cn-1a2b3c4d');
		expect(result?.modelId).toBe('MiniMax-M3');
		expect(result?.modelRef).toBe('minimax-portal/MiniMax-M3');
	});

	it('账户无 key 时返回 null（回退本地解析）', () => {
		expect(
			resolveIdeModelFromPlatformAccounts(
				{
					entry: { id: 'ocm-custom-abc12345-model-x', requestName: 'model-x' },
					provider: { providerId: 'ocp-custom-abc12345' },
				},
				[makeAccount({ apiKey: '' })],
			),
		).toBeNull();
	});

	it('无账户命中时返回 null', () => {
		expect(
			resolveIdeModelFromPlatformAccounts(
				{
					entry: { id: 'ocm-gone-account-model-x', requestName: 'model-x' },
					provider: { providerId: 'ocp-gone-account' },
				},
				[makeAccount({})],
			),
		).toBeNull();
	});

	it('非 ocm- 条目不受 entry id 影响（既有行为不变）', () => {
		const result = resolveIdeModelFromPlatformAccounts(
			{
				entry: { id: 'entry-1', requestName: 'zai/glm' },
				provider: { providerId: 'ocp-zai' },
			},
			[makeAccount({ id: 'zai', runtimeKey: 'zai' })],
		);
		expect(result?.modelId).toBe('glm');
	});
});
