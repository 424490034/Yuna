/**
 * 模型提供商备份格式测试：导出凭据边界、往返校验与非法输入拒绝。
 */

import type { UserLlmProvider, UserModelEntry } from '../../../../../../agent-chat/src/utils/modelCatalog';
import type { ProviderPoliciesSettings, ProviderPolicySetting } from '../../../../../../agent-chat/src/types/providerPolicyTypes';
import type { ProviderIdentitySettings } from '../../../../../../agent-chat/src/utils/providerIdentitySettings';
import {
	MODEL_PROVIDER_BACKUP_FORMAT,
	MODEL_PROVIDER_BACKUP_VERSION,
	createModelProviderBackup,
	createModelProviderBackupJson,
	parseModelProviderBackup,
	type ModelProviderBackupContext,
} from '../modelProviderBackupFormat';

/** 本地提供商夹具 */
const localProvider: UserLlmProvider = {
	id: 'local-1',
	displayName: '本地提供商',
	paradigm: 'openai-compatible',
	apiKey: 'sk-local-secret',
	baseURL: 'https://api.example.com/v1',
	providerIdentity: { preset: 'custom' },
	proxy: { mode: 'custom', url: 'http://127.0.0.1:7890' },
	codexAuth: {
		idToken: 'id-token',
		accessToken: 'access-token',
		refreshToken: 'refresh-token',
		lastRefreshAt: 1,
	},
};

/** 平台提供商夹具 */
const platformProvider: UserLlmProvider = {
	id: 'ocp-acct-1',
	displayName: '平台提供商',
	paradigm: 'anthropic',
	baseURL: 'https://api.anthropic.com',
};

/** 本地模型夹具 */
const localModel: UserModelEntry = {
	id: 'model-1',
	providerId: 'local-1',
	displayName: 'DeepSeek V4 Flash',
	requestName: 'deepseek-v4.1-flash',
	maxOutputTokens: 8192,
	contextWindowTokens: 131072,
	temperatureMode: 'custom',
	temperature: 0.3,
	supportsVision: true,
};

/** 平台模型夹具 */
const platformModel: UserModelEntry = {
	id: 'ocm-acct-1-claude',
	providerId: 'ocp-acct-1',
	displayName: 'Claude',
	requestName: 'claude-sonnet-4-5',
};

/** 构造覆盖全部字段的导出上下文 */
function context(): ModelProviderBackupContext {
	const localPolicies: ProviderPoliciesSettings = { 'local-1': { disabledReason: '维护中' } };
	const platformPolicy: ProviderPolicySetting = { loginWarning: '登录前确认' };
	const identityOverride: ProviderIdentitySettings = { preset: 'claude-code' };
	const proxyOverride = { mode: 'none' as const };
	return {
		localProviders: [localProvider],
		localModels: [localModel],
		localPolicies,
		platformProviders: [platformProvider],
		platformModels: [platformModel],
		platformIdentityOverrides: { 'ocp-acct-1': identityOverride },
		platformProxyOverrides: { 'ocp-acct-1': proxyOverride },
		platformPolicies: { 'acct-1': platformPolicy },
	};
}

/** 取合法枚举的原始导出对象并转换成普通 JSON */
function exportedJson(): string {
	return createModelProviderBackupJson(
		createModelProviderBackup(context(), {
			includesCredentials: false,
			exportedAt: '2026-12-23T00:00:00.000Z',
		}),
	);
}

describe('createModelProviderBackup', () => {
	it('导出全部提供商，默认不含凭据且平台覆盖层被归一化进条目', () => {
		const backup = createModelProviderBackup(context(), {
			includesCredentials: false,
			exportedAt: '2026-12-23T00:00:00.000Z',
		});
		expect(backup.format).toBe(MODEL_PROVIDER_BACKUP_FORMAT);
		expect(backup.version).toBe(MODEL_PROVIDER_BACKUP_VERSION);
		expect(backup.includesCredentials).toBe(false);
		expect(backup.providers.map((p) => p.source)).toEqual(['local', 'platform']);
		expect(JSON.stringify(backup)).not.toContain('sk-local-secret');
		expect(JSON.stringify(backup)).not.toContain('refresh-token');
		const platform = backup.providers[1];
		expect(platform.provider.providerIdentity).toEqual({ preset: 'claude-code' });
		expect(platform.provider.proxy).toEqual({ mode: 'none' });
		expect(platform.policy).toEqual({ loginWarning: '登录前确认' });
		expect(platform.models[0]).toMatchObject({ requestName: 'claude-sonnet-4-5' });
		expect(JSON.stringify(backup)).not.toContain('ocm-acct-1-claude');
	});

	it('显式包含凭据时只写本地凭据，平台来源始终不带凭据', () => {
		const ctx = context();
		ctx.platformProviders = [{ ...platformProvider, apiKey: 'sk-platform-never-exported' }];
		const result = parseModelProviderBackup(
			JSON.parse(
				createModelProviderBackupJson(
					createModelProviderBackup(ctx, {
						includesCredentials: true,
						exportedAt: '2026-12-23T00:00:00.000Z',
					}),
				),
			),
		);
		expect(result.ok).toBe(true);
		if (!result.ok) {
			return;
		}
		expect(result.backup.includesCredentials).toBe(true);
		const local = result.backup.providers.find((p) => p.source === 'local');
		const platform = result.backup.providers.find((p) => p.source === 'platform');
		expect(local?.provider.apiKey).toBe('sk-local-secret');
		expect(local?.provider.codexAuth?.refreshToken).toBe('refresh-token');
		expect(platform?.provider.apiKey).toBeUndefined();
		expect(JSON.stringify(result.backup)).not.toContain('sk-platform-never-exported');
	});

	it('同一 ID 同时存在本地与平台镜像时只导出一次并合并其模型', () => {
		const ctx = context();
		ctx.platformProviders = [
			...ctx.platformProviders,
			{ id: 'local-1', displayName: '平台镜像', paradigm: 'openai-compatible' },
		];
		ctx.platformModels = [
			...ctx.platformModels,
			{ id: 'mirror-model-1', providerId: 'local-1', displayName: '镜像模型', requestName: 'mirror-model' },
		];
		const backup = createModelProviderBackup(ctx, {
			includesCredentials: false,
			exportedAt: '2026-12-23T00:00:00.000Z',
		});
		expect(backup.providers).toHaveLength(2);
		expect(backup.providers[0]).toMatchObject({ source: 'local', sourceId: 'local-1' });
		expect(backup.providers[0].models.map((item) => item.requestName)).toEqual([
			'deepseek-v4.1-flash',
			'mirror-model',
		]);
		expect(parseModelProviderBackup(JSON.parse(createModelProviderBackupJson(backup))).ok).toBe(true);
	});

	it('本地存储的 ocp 平台镜像仍按平台来源导出并始终省略凭据', () => {
		const ctx = context();
		ctx.localProviders = [
			{ ...localProvider, id: 'ocp-local-mirror', apiKey: 'must-not-export-mirror-key' },
		];
		const backup = createModelProviderBackup(ctx, {
			includesCredentials: true,
			exportedAt: '2026-12-23T00:00:00.000Z',
		});
		expect(backup.providers[0]).toMatchObject({ source: 'platform', sourceId: 'ocp-local-mirror' });
		expect(backup.providers[0].provider.apiKey).toBeUndefined();
		expect(JSON.stringify(backup)).not.toContain('must-not-export-mirror-key');
	});

	it('迁移本地提供商的策略按迁移账户键导出', () => {
		const ctx = context();
		ctx.localProviders = [
			{ ...localProvider, id: 'legacy-1', migratedToAccountId: 'acct-legacy' },
		];
		ctx.localModels = [];
		ctx.localPolicies = { 'acct-legacy': { disabledReason: '迁移策略' } };
		const backup = createModelProviderBackup(ctx, {
			includesCredentials: false,
			exportedAt: '2026-12-23T00:00:00.000Z',
		});
		expect(backup.providers[0].policy).toEqual({ disabledReason: '迁移策略' });
	});
});

describe('parseModelProviderBackup', () => {
	it('合法导出可往返并剥离未知字段', () => {
		const raw = JSON.parse(exportedJson()) as Record<string, unknown>;
		raw.injected = 'drop-me';
		const providers = raw.providers as Array<Record<string, unknown>>;
		const provider = providers[0].provider as Record<string, unknown>;
		provider.injected = 'drop-me';
		const parsed = parseModelProviderBackup(raw);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) {
			return;
		}
		expect(parsed.backup.providers).toHaveLength(2);
		expect(JSON.stringify(parsed.backup)).not.toContain('injected');
		expect(parsed.backup.providers[0].models[0]).toMatchObject({
			displayName: 'DeepSeek V4 Flash',
			requestName: 'deepseek-v4.1-flash',
			contextWindowTokens: 131072,
			temperatureMode: 'custom',
			supportsVision: true,
		});
		expect(parsed.backup.providers[0].policy).toEqual({ disabledReason: '维护中' });
	});

	it.each([
		[null, '文件内容无效'],
		[{ format: 'unknown', version: 1 }, 'format'],
		[{ format: MODEL_PROVIDER_BACKUP_FORMAT, version: 2 }, 'version'],
		[
			{
				format: MODEL_PROVIDER_BACKUP_FORMAT,
				version: 1,
				exportedAt: 'not-a-date',
				includesCredentials: false,
				providers: [],
			},
			'exportedAt',
		],
		[
			{
				format: MODEL_PROVIDER_BACKUP_FORMAT,
				version: 1,
				exportedAt: '2026-12-23T00:00:00.000Z',
				includesCredentials: false,
				providers: [
					{ source: 'local', sourceId: 'same', provider: { displayName: 'a', paradigm: 'openai-compatible' }, models: [] },
					{ source: 'local', sourceId: 'same', provider: { displayName: 'b', paradigm: 'openai-compatible' }, models: [] },
				],
			},
			'sourceId',
		],
	])('拒绝非法输入 %#', (raw, fragment) => {
		const parsed = parseModelProviderBackup(raw as unknown);
		expect(parsed.ok).toBe(false);
		if (!parsed.ok) {
			expect(parsed.error).toContain(fragment);
		}
	});

	it('拒绝非法协议、超限数组与非法数字', () => {
		const base = JSON.parse(exportedJson()) as {
			providers: Array<{ provider: Record<string, unknown>; models: Array<Record<string, unknown>> }>;
		};
		base.providers[0].provider.paradigm = 'unknown';
		expect(parseModelProviderBackup(base).ok).toBe(false);

		const invalidNumber = JSON.parse(exportedJson()) as typeof base;
		invalidNumber.providers[0].models[0].contextWindowTokens = 1.5;
		expect(parseModelProviderBackup(invalidNumber).ok).toBe(false);

		const tooMany = JSON.parse(exportedJson()) as {
			providers: Array<{ sourceId: string }>;
		};
		tooMany.providers = Array.from({ length: 1001 }, (_, index) => ({
			...JSON.parse(exportedJson()).providers[0],
			sourceId: `p-${index}`,
		}));
		expect(parseModelProviderBackup(tooMany).ok).toBe(false);
	});

	it('忽略非配置的 OAuth 用量缓存，避免畸形日期进入界面', () => {
		const ctx = context();
		ctx.localProviders = [
			{
				...localProvider,
				oauthAuth: {
					provider: 'antigravity',
					accessToken: 'access',
					refreshToken: 'refresh',
					lastRefreshAt: 1,
				},
			},
		];
		const raw = JSON.parse(
			createModelProviderBackupJson(
				createModelProviderBackup(ctx, {
					includesCredentials: true,
					exportedAt: '2026-12-23T00:00:00.000Z',
				}),
			),
		) as {
			providers: Array<{ provider: { oauthAuth?: Record<string, unknown> } }>;
		};
		raw.providers[0].provider.oauthAuth = {
			...(raw.providers[0].provider.oauthAuth ?? {}),
			usage: { provider: 'antigravity', updatedAt: 'bad-date', known: true },
		};
		const parsed = parseModelProviderBackup(raw);
		expect(parsed.ok).toBe(true);
		if (parsed.ok) {
			expect(parsed.backup.providers[0].provider.oauthAuth?.usage).toBeUndefined();
			expect(parsed.backup.providers[0].provider.oauthAuth?.accessToken).toBe('access');
		}
	});

	it('拒绝空请求名与越界温度，并归一化名称首尾空白', () => {
		const raw = JSON.parse(exportedJson()) as {
			providers: Array<{ models: Array<Record<string, unknown>> }>;
		};
		const emptyName = JSON.parse(JSON.stringify(raw)) as typeof raw;
		emptyName.providers[0].models[0].requestName = '   ';
		expect(parseModelProviderBackup(emptyName).ok).toBe(false);

		const hot = JSON.parse(JSON.stringify(raw)) as typeof raw;
		hot.providers[0].models[0].temperatureMode = 'custom';
		hot.providers[0].models[0].temperature = 3;
		expect(parseModelProviderBackup(hot).ok).toBe(false);

		const padded = JSON.parse(JSON.stringify(raw)) as typeof raw;
		padded.providers[0].models[0].displayName = '   ';
		padded.providers[0].models[0].requestName = '  normalized-model  ';
		const parsed = parseModelProviderBackup(padded);
		expect(parsed.ok).toBe(true);
		if (parsed.ok) {
			expect(parsed.backup.providers[0].models[0]).toMatchObject({
				displayName: 'normalized-model',
				requestName: 'normalized-model',
			});
		}
	});
});
