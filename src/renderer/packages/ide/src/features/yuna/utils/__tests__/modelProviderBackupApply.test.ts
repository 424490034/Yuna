/**
 * 模型提供商备份应用测试：预览冲突、逐项动作、默认模型与复制草稿。
 */

import type { UserLlmProvider, UserModelEntry } from '../../../../../../agent-chat/src/utils/modelCatalog';
import type {
	ModelProviderBackupContext,
	ModelProviderBackupEntry,
	ModelProviderBackupFileV1,
} from '../modelProviderBackupFormat';
import {
	MODEL_PROVIDER_BACKUP_FORMAT,
	MODEL_PROVIDER_BACKUP_VERSION,
	createModelProviderBackup,
} from '../modelProviderBackupFormat';
import {
	applyModelProviderImport,
	createModelProviderCopyDraft,
	createModelProviderImportPreview,
	type ModelProviderCopySource,
	type ModelProviderImportContext,
} from '../modelProviderBackupApply';

/** 本地提供商夹具 */
const localProvider: UserLlmProvider = {
	id: 'p1',
	displayName: '旧本地',
	paradigm: 'openai-compatible',
	baseURL: 'https://old.example.com',
	apiKey: 'old-secret',
};

/** 本地模型夹具 */
const localModel: UserModelEntry = {
	id: 'm1',
	providerId: 'p1',
	displayName: '旧模型',
	requestName: 'model-old',
};

/** 构造导入上下文 */
function importContext(overrides: Partial<ModelProviderImportContext> = {}): ModelProviderImportContext {
	return {
		localProviders: [localProvider],
		localEntries: [localModel],
		defaultModel: 'm1',
		policies: { p1: { disabledReason: '旧策略' } },
		...overrides,
	};
}

/** 构造备份提供商条目 */
function entry(overrides: Partial<ModelProviderBackupEntry> & { sourceId: string }): ModelProviderBackupEntry {
	const { sourceId, ...rest } = overrides;
	return {
		source: 'local',
		sourceId,
		provider: {
			displayName: '导入提供商',
			paradigm: 'openai-compatible',
			baseURL: 'https://new.example.com',
			apiKey: 'new-secret',
		},
		models: [
			{
				displayName: '新模型',
				requestName: 'model-new',
				contextWindowTokens: 128000,
				temperatureMode: 'auto',
			},
		],
		...rest,
	};
}

/** 构造备份文件 */
function backup(providers: ModelProviderBackupEntry[]): ModelProviderBackupFileV1 {
	return {
		format: MODEL_PROVIDER_BACKUP_FORMAT,
		version: MODEL_PROVIDER_BACKUP_VERSION,
		exportedAt: '2026-12-23T00:00:00.000Z',
		includesCredentials: true,
		providers,
	};
}

/** 生成递增的确定性 id */
function idFactory(): () => string {
	let next = 0;
	return () => `x${++next}`;
}

/** 构造导出上下文 */
function exportContext(): ModelProviderBackupContext {
	return {
		localProviders: [localProvider],
		localModels: [localModel],
		localPolicies: { p1: { disabledReason: '旧策略' } },
		platformProviders: [
			{
				id: 'ocp-acct',
				displayName: '平台提供商',
				paradigm: 'anthropic',
				baseURL: 'https://api.anthropic.com',
				apiKey: 'platform-secret-not-readable',
			},
		],
		platformModels: [
			{ id: 'ocm-acct-claude', providerId: 'ocp-acct', displayName: 'Claude', requestName: 'claude-sonnet-4-5' },
		],
		platformIdentityOverrides: { 'ocp-acct': { preset: 'claude-code' } },
		platformPolicies: { acct: { loginWarning: '确认登录' } },
	};
}

describe('createModelProviderImportPreview', () => {
	it('区分冲突、默认动作与平台不可覆盖', () => {
		const ctx = importContext();
		const input = backup([
			entry({ sourceId: 'p1', provider: { ...entry({ sourceId: 'p1' }).provider, displayName: '新本地' } }),
			entry({ sourceId: 'p2', provider: { ...entry({ sourceId: 'p2' }).provider, apiKey: undefined } }),
			entry({
				sourceId: 'ocp-acct',
				source: 'platform',
				provider: { displayName: '平台', paradigm: 'anthropic', baseURL: 'https://api.anthropic.com' },
			}),
		]);
		const preview = createModelProviderImportPreview(input, ctx);
		const first = preview[0];
		const second = preview[1];
		const third = preview[2];
		expect(first).toMatchObject({
			conflict: true,
			canOverwrite: true,
			removedModelCount: 1,
			clearsDefaultModel: true,
			defaultAction: 'skip',
			requiresCredentials: false,
		});
		expect(second).toMatchObject({ conflict: false, canOverwrite: false, defaultAction: 'copy', requiresCredentials: true });
		expect(third).toMatchObject({
			source: 'platform',
			conflict: false,
			canOverwrite: false,
			defaultAction: 'copy',
			requiresCredentials: true,
		});
	});

	it('平台记录带凭据也按需补凭据展示，冲突的平台 id 不可覆盖', () => {
		const ctx = importContext({
			localProviders: [
				...importContext().localProviders,
				{ id: 'ocp-acct', displayName: '平台只读', paradigm: 'openai-compatible' },
			],
		});
		const preview = createModelProviderImportPreview(
			backup([
				entry({
					sourceId: 'ocp-acct',
					source: 'platform',
					provider: { displayName: '平台', paradigm: 'openai-compatible', apiKey: 'ignored' },
				}),
			]),
			ctx,
		);
		expect(preview[0]).toMatchObject({
			conflict: true,
			canOverwrite: false,
			defaultAction: 'skip',
			requiresCredentials: true,
		});
	});
});

describe('applyModelProviderImport', () => {
	it('覆盖整体替换同 id 提供商和模型，清空默认模型并继承新策略', () => {
		const ctx = importContext();
		const input = backup([
			entry({
				sourceId: 'p1',
				models: [
					{ displayName: '新模型 A', requestName: 'model-a' },
					{ displayName: '新模型 B', requestName: 'model-b' },
				],
				policy: { loginWarning: '新策略' },
			}),
		]);
		const result = applyModelProviderImport(input, { p1: 'overwrite' }, ctx);
		expect(result.hasChanges).toBe(true);
		expect(result.overwrittenCount).toBe(1);
		expect(result.providers).toHaveLength(1);
		expect(result.providers[0]).toMatchObject({
			id: 'p1',
			displayName: '导入提供商',
			apiKey: 'new-secret',
			baseURL: 'https://new.example.com',
		});
		expect(result.entries).toHaveLength(2);
		expect(result.entries.every((model) => model.providerId === 'p1' && model.id !== 'm1')).toBe(true);
		expect(result.defaultModel).toBe('');
		expect(result.policies).toEqual({ p1: { loginWarning: '新策略' } });
	});

	it('覆盖迁移本地提供商时清理迁移账户下的旧策略', () => {
		const ctx = importContext({
			localProviders: [{ ...localProvider, id: 'legacy-1', migratedToAccountId: 'acct-legacy' }],
			localEntries: [{ ...localModel, providerId: 'legacy-1' }],
			policies: { 'acct-legacy': { disabledReason: '旧迁移策略' } },
		});
		const result = applyModelProviderImport(backup([entry({ sourceId: 'legacy-1' })]), { 'legacy-1': 'overwrite' }, ctx);
		expect(result.policies['acct-legacy']).toBeUndefined();
		expect(result.providers[0].migratedToAccountId).toBeUndefined();
		expect(result.defaultModel).toBe('');
	});

	it('全部跳过时结果与输入一致且 hasChanges=false', () => {
		const ctx = importContext();
		const input = backup([entry({ sourceId: 'p1' })]);
		const result = applyModelProviderImport(input, { p1: 'skip' }, ctx);
		expect(result.hasChanges).toBe(false);
		expect(result.providers).toEqual(ctx.localProviders);
		expect(result.entries).toEqual(ctx.localEntries);
		expect(result.policies).toEqual(ctx.policies);
		expect(result.defaultModel).toBe('m1');
		expect(result.skippedCount).toBe(1);
	});

	it('无冲突默认新增副本并生成不冲突的新 id，不改默认模型', () => {
		const ctx = importContext({ idFactory: idFactory() });
		const input = backup([
			entry({ sourceId: 'fresh', provider: { ...entry({ sourceId: 'fresh' }).provider, apiKey: undefined } }),
		]);
		const result = applyModelProviderImport(input, {}, ctx);
		expect(result.addedCount).toBe(1);
		expect(result.hasChanges).toBe(true);
		expect(result.providers).toHaveLength(2);
		const added = result.providers[1];
		expect(added.id).not.toBe('fresh');
		expect(added.id).not.toBe('p1');
		expect(added.apiKey).toBeUndefined();
		expect(result.entries).toHaveLength(2);
		expect(result.entries[1].providerId).toBe(added.id);
		expect(result.entries[1].id).not.toBe('m1');
		expect(result.defaultModel).toBe('m1');
		expect(result.credentialsNeededCount).toBe(1);
	});

	it('平台来源即使带凭据也转为无凭据本地项，并带入策略', () => {
		const ctx = importContext({ idFactory: idFactory() });
		const input = backup([
			entry({
				sourceId: 'ocp-acct',
				source: 'platform',
				provider: {
					displayName: '平台',
					paradigm: 'anthropic',
					apiKey: 'must-not-import',
					providerIdentity: { preset: 'claude-code' },
				},
				policy: { loginWarning: '平台策略' },
			}),
		]);
		const result = applyModelProviderImport(input, {}, ctx);
		const added = result.providers.find((provider) => provider.displayName === '平台');
		expect(added).toMatchObject({ paradigm: 'anthropic', providerIdentity: { preset: 'claude-code' } });
		expect(added).not.toHaveProperty('apiKey');
		expect(added?.id.startsWith('ocp-')).toBe(false);
		expect(result.policies[added?.id ?? '']).toEqual({ loginWarning: '平台策略' });
		expect(result.credentialsNeededCount).toBe(1);
	});

	it('同一输入重复应用不会产生 id 冲突', () => {
		const ctx = importContext({ idFactory: idFactory() });
		const input = backup([entry({ sourceId: 'fresh' })]);
		const first = applyModelProviderImport(input, {}, ctx);
		const second = applyModelProviderImport(input, {}, { ...ctx, localProviders: first.providers, localEntries: first.entries });
		const ids = [...second.providers.map((provider) => provider.id), ...second.entries.map((model) => model.id)];
		expect(new Set(ids).size).toBe(ids.length);
	});
});

describe('createModelProviderCopyDraft', () => {
	it('本地来源复制凭据并生成新 id 与新模型归属，移除迁移标记', () => {
		const source: ModelProviderCopySource = {
			source: 'local',
			provider: {
				...localProvider,
				providerIdentity: { preset: 'custom' },
				proxy: { mode: 'none' },
				migratedToAccountId: 'old-account',
				codexAuth: {
					idToken: 'id',
					accessToken: 'access',
					refreshToken: 'refresh',
					lastRefreshAt: 1,
				},
			},
			models: [localModel],
			policy: { loginWarning: '确认' },
		};
		const draft = createModelProviderCopyDraft(source, idFactory());
		expect(draft.credentialsMissing).toBe(false);
		expect(draft.provider.id).not.toBe(localProvider.id);
		expect(draft.provider.apiKey).toBe('old-secret');
		expect(draft.provider.codexAuth?.refreshToken).toBe('refresh');
		expect(draft.provider.migratedToAccountId).toBeUndefined();
		expect(draft.models).toHaveLength(1);
		expect(draft.models[0]).toMatchObject({ providerId: draft.provider.id, requestName: 'model-old' });
		expect(draft.models[0].id).not.toBe(localModel.id);
		expect(draft.policy).toEqual({ loginWarning: '确认' });
	});

	it('平台来源复制转为无凭据本地草稿，凭据缺失标记为 true', () => {
		const source: ModelProviderCopySource = {
			source: 'platform',
			provider: {
				...localProvider,
				id: 'ocp-acct',
				apiKey: 'platform-secret',
				codexAuth: { idToken: 'id', accessToken: 'a', refreshToken: 'r', lastRefreshAt: 1 },
				providerIdentity: { preset: 'claude-code' },
			},
			models: [localModel],
		};
		const draft = createModelProviderCopyDraft(source, idFactory());
		expect(draft.credentialsMissing).toBe(true);
		expect(draft.provider.id).not.toBe('ocp-acct');
		expect(draft.provider.apiKey).toBeUndefined();
		expect(draft.provider.codexAuth).toBeUndefined();
		expect(draft.provider.providerIdentity).toEqual({ preset: 'claude-code' });
		expect(draft.models[0].providerId).toBe(draft.provider.id);
	});

	it('本地无密钥网关复制仍视为本地来源，不误报凭据缺失', () => {
		const draft = createModelProviderCopyDraft(
			{
				source: 'local',
				provider: { id: 'p-ollama', displayName: 'Ollama', paradigm: 'openai-compatible' },
				models: [],
			},
			idFactory(),
		);
		expect(draft.credentialsMissing).toBe(false);
		expect(draft.provider.apiKey).toBeUndefined();
	});
});

describe('导出与导入组合', () => {
	it('本地导出往返后覆盖导入可恢复提供商、模型与凭据', () => {
		const exported = createModelProviderBackup(exportContext(), {
			includesCredentials: true,
			exportedAt: '2026-12-23T00:00:00.000Z',
		});
		const ctx = importContext({ idFactory: idFactory() });
		const preview = createModelProviderImportPreview(exported, ctx);
		expect(preview).toHaveLength(2);
		const actions: Record<string, 'overwrite' | 'copy' | 'skip'> = { p1: 'overwrite' };
		const result = applyModelProviderImport(exported, actions, ctx);
		expect(result.overwrittenCount).toBe(1);
		expect(result.addedCount).toBe(1);
		expect(result.providers.find((provider) => provider.id === 'p1')?.apiKey).toBe('old-secret');
		expect(result.policies.p1).toEqual({ disabledReason: '旧策略' });
	});
});
