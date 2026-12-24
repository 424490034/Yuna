/**
 * 模型提供商备份应用：导入预览、逐项动作应用与单提供商复制草稿。
 */

import type { ProviderPoliciesSettings, ProviderPolicySetting } from '../../../../../agent-chat/src/types/providerPolicyTypes';
import type {
	CodexAuthRecord,
	ProviderOAuthAuthRecord,
	UserLlmProvider,
	UserModelEntry,
} from '../../../../../agent-chat/src/utils/modelCatalog';
import type { ProviderIdentitySettings } from '../../../../../agent-chat/src/utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../shared/ide/proxySettings';
import {
	MODEL_PROVIDER_BACKUP_FORMAT,
	MODEL_PROVIDER_BACKUP_VERSION,
	type ModelProviderBackupEntry,
	type ModelProviderBackupFileV1,
	type ModelProviderBackupModel,
	type ModelProviderBackupProvider,
	type ModelProviderBackupSource,
} from './modelProviderBackupFormat';
import { isPlatformProviderId, providerPolicyKeyOf } from './providerPolicyKey';

/** 导入动作 */
export type ModelProviderImportAction = 'copy' | 'overwrite' | 'skip';
/** 导入选择表：sourceId → 动作 */
export type ModelProviderImportActions = Readonly<Record<string, ModelProviderImportAction>>;

/** 导入应用上下文 */
export interface ModelProviderImportContext {
	localProviders: readonly UserLlmProvider[];
	localEntries: readonly UserModelEntry[];
	defaultModel: string;
	policies: ProviderPoliciesSettings;
	idFactory?: () => string;
}

/** 单条导入预览 */
export interface ModelProviderImportPreviewItem {
	sourceId: string;
	providerName: string;
	source: ModelProviderBackupSource;
	modelCount: number;
	hasCredentials: boolean;
	requiresCredentials: boolean;
	conflict: boolean;
	canOverwrite: boolean;
	removedModelCount: number;
	clearsDefaultModel: boolean;
	defaultAction: 'copy' | 'skip';
}

/** 导入应用结果 */
export interface ModelProviderImportResult {
	providers: UserLlmProvider[];
	entries: UserModelEntry[];
	policies: ProviderPoliciesSettings;
	defaultModel: string;
	addedCount: number;
	overwrittenCount: number;
	skippedCount: number;
	credentialsNeededCount: number;
	hasChanges: boolean;
}

/** 复制来源（平台覆盖层应先注入 provider） */
export interface ModelProviderCopySource {
	provider: UserLlmProvider;
	models: readonly UserModelEntry[];
	policy?: ProviderPolicySetting;
	source: ModelProviderBackupSource;
}

/** 复制草稿 */
export interface ModelProviderCopyDraft {
	provider: UserLlmProvider;
	models: UserModelEntry[];
	policy?: ProviderPolicySetting;
	credentialsMissing: boolean;
}

/** 生成随机 id */
function defaultRandomId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 在已占用集合中生成唯一 id */
function createUniqueId(used: Set<string>, prefix: string, idFactory?: () => string): string {
	const factory = idFactory ?? defaultRandomId;
	for (let attempt = 0; attempt < 100; attempt++) {
		const candidate = `${prefix}${factory()}`;
		if (!used.has(candidate)) {
			used.add(candidate);
			return candidate;
		}
	}
	let fallbackIndex = 0;
	while (used.has(`${prefix}fallback-${Date.now()}-${fallbackIndex}`)) {
		fallbackIndex++;
	}
	const fallback = `${prefix}fallback-${Date.now()}-${fallbackIndex}`;
	used.add(fallback);
	return fallback;
}

/** 备份中是否含任一非空凭据 */
function hasBackupCredentials(provider: ModelProviderBackupProvider): boolean {
	return Boolean(
		(provider.apiKey !== undefined && provider.apiKey.trim().length > 0) ||
			provider.codexAuth !== undefined ||
			provider.oauthAuth !== undefined,
	);
}

/** 复制来源配置为本地草稿提供商 */
function buildCopiedProvider(
	source: ModelProviderCopySource,
	id: string,
): { provider: UserLlmProvider; credentialsMissing: boolean } {
	const sourceProvider = source.provider;
	const isPlatform = source.source === 'platform';
	const provider: UserLlmProvider = {
		id,
		displayName: sourceProvider.displayName ?? '',
		paradigm: sourceProvider.paradigm,
	};
	if (sourceProvider.baseURL !== undefined) provider.baseURL = sourceProvider.baseURL;
	if (sourceProvider.providerIdentity !== undefined) {
		provider.providerIdentity = sourceProvider.providerIdentity as ProviderIdentitySettings;
	}
	if (sourceProvider.proxy !== undefined) provider.proxy = sourceProvider.proxy as ProviderProxyOverride;
	if (!isPlatform) {
		if (sourceProvider.apiKey !== undefined) provider.apiKey = sourceProvider.apiKey;
		if (sourceProvider.codexAuth !== undefined) provider.codexAuth = sourceProvider.codexAuth as CodexAuthRecord;
		if (sourceProvider.oauthAuth !== undefined) provider.oauthAuth = sourceProvider.oauthAuth as ProviderOAuthAuthRecord;
	}
	return { provider, credentialsMissing: isPlatform };
}

/** 由备份条目构造本地提供商配置 */
function buildProviderFromBackup(entry: ModelProviderBackupEntry, id: string): UserLlmProvider {
	const backupProvider = entry.provider;
	const provider: UserLlmProvider = {
		id,
		displayName: backupProvider.displayName,
		paradigm: backupProvider.paradigm,
	};
	if (backupProvider.baseURL !== undefined) provider.baseURL = backupProvider.baseURL;
	if (backupProvider.providerIdentity !== undefined) {
		provider.providerIdentity = backupProvider.providerIdentity;
	}
	if (backupProvider.proxy !== undefined) provider.proxy = backupProvider.proxy;
	if (entry.source === 'local') {
		if (backupProvider.apiKey !== undefined) provider.apiKey = backupProvider.apiKey;
		if (backupProvider.codexAuth !== undefined) provider.codexAuth = backupProvider.codexAuth;
		if (backupProvider.oauthAuth !== undefined) provider.oauthAuth = backupProvider.oauthAuth;
	}
	return provider;
}

/** 备份模型字段转为带新 id 的本地模型条目 */
function buildEntryFromBackup(model: ModelProviderBackupModel, id: string, providerId: string): UserModelEntry {
	return {
		id,
		providerId,
		...model,
	};
}

/** 复制模板块 */
function cloneCopiedModel(model: UserModelEntry, id: string, providerId: string): UserModelEntry {
	return {
		id,
		providerId,
		displayName: model.displayName,
		requestName: model.requestName,
		...(model.maxOutputTokens !== undefined ? { maxOutputTokens: model.maxOutputTokens } : {}),
		...(model.contextWindowTokens !== undefined ? { contextWindowTokens: model.contextWindowTokens } : {}),
		...(model.temperatureMode !== undefined ? { temperatureMode: model.temperatureMode } : {}),
		...(model.temperature !== undefined ? { temperature: model.temperature } : {}),
		...(model.supportsVision !== undefined ? { supportsVision: model.supportsVision } : {}),
	};
}

/** 构造单条预览 */
function previewForEntry(entry: ModelProviderBackupEntry, context: ModelProviderImportContext): ModelProviderImportPreviewItem {
	const existingProvider = context.localProviders.find((provider) => provider.id === entry.sourceId);
	const conflict = existingProvider !== undefined;
	const existingModels = conflict
		? context.localEntries.filter((model) => model.providerId === entry.sourceId)
		: [];
	const hasCredentials = entry.source === 'local' && hasBackupCredentials(entry.provider);
	return {
		sourceId: entry.sourceId,
		providerName: entry.provider.displayName,
		source: entry.source,
		modelCount: entry.models.length,
		hasCredentials,
		requiresCredentials: entry.source === 'platform' || !hasCredentials,
		conflict,
		canOverwrite: conflict && !isPlatformProviderId(entry.sourceId),
		removedModelCount: existingModels.length,
		clearsDefaultModel: conflict && existingModels.some((model) => model.id === context.defaultModel),
		defaultAction: conflict ? 'skip' : 'copy',
	};
}

/**
 * 计算导入预览。冲突默认跳过；无冲突默认新增副本；平台来源不可覆盖。
 */
export function createModelProviderImportPreview(
	backup: ModelProviderBackupFileV1,
	context: ModelProviderImportContext,
): ModelProviderImportPreviewItem[] {
	if (backup.format !== MODEL_PROVIDER_BACKUP_FORMAT || backup.version !== MODEL_PROVIDER_BACKUP_VERSION) {
		return [];
	}
	return backup.providers.map((entry) => previewForEntry(entry, context));
}

/** 复制草稿：本地继承凭据，平台转为无凭据本地草稿 */
export function createModelProviderCopyDraft(
	source: ModelProviderCopySource,
	idFactory?: () => string,
): ModelProviderCopyDraft {
	const usedProviderIds = new Set<string>([source.provider.id]);
	const usedModelIds = new Set<string>(source.models.map((model) => model.id));
	const providerId = createUniqueId(usedProviderIds, 'prov-', idFactory);
	const { provider, credentialsMissing } = buildCopiedProvider(source, providerId);
	const models = source.models.map((model) =>
		cloneCopiedModel(model, createUniqueId(usedModelIds, 'm-', idFactory), providerId),
	);
	return {
		provider,
		models,
		...(source.policy ? { policy: { ...source.policy } } : {}),
		credentialsMissing,
	};
}

/**
 * 应用导入动作。输出全部为副本对象，不修改输入上下文。
 */
export function applyModelProviderImport(
	backup: ModelProviderBackupFileV1,
	actions: ModelProviderImportActions,
	context: ModelProviderImportContext,
): ModelProviderImportResult {
	const previews = createModelProviderImportPreview(backup, context);
	let nextProviders = [...context.localProviders];
	let nextEntries = [...context.localEntries];
	const nextPolicies: ProviderPoliciesSettings = { ...context.policies };
	let nextDefaultModel = context.defaultModel;
	const usedProviderIds = new Set(nextProviders.map((provider) => provider.id));
	const usedModelIds = new Set(nextEntries.map((model) => model.id));
	let addedCount = 0;
	let overwrittenCount = 0;
	let skippedCount = 0;
	let credentialsNeededCount = 0;

	backup.providers.forEach((entry, index) => {
		const preview = previews[index];
		const action = actions[entry.sourceId] ?? preview.defaultAction;
		if (action === 'skip') {
			skippedCount++;
			return;
		}
		const canOverwrite = preview.canOverwrite;
		const effectiveAction: ModelProviderImportAction = action === 'overwrite' && canOverwrite ? 'overwrite' : 'copy';
		let targetId: string;
		if (effectiveAction === 'overwrite') {
			targetId = entry.sourceId;
			const removedModels = nextEntries.filter((model) => model.providerId === targetId);
			for (const model of removedModels) {
				usedModelIds.delete(model.id);
			}
			if (removedModels.some((model) => model.id === nextDefaultModel)) {
				nextDefaultModel = '';
			}
			// info 覆盖同时清理提供商旧 id 与迁移账户 id 下的策略，避免残留约束
			const oldPolicyKeys = new Set<string>([targetId]);
			const previousProvider = nextProviders.find((provider) => provider.id === targetId);
			if (previousProvider) {
				oldPolicyKeys.add(providerPolicyKeyOf(previousProvider));
			}
			for (const oldPolicyKey of oldPolicyKeys) {
				delete nextPolicies[oldPolicyKey];
			}
			nextProviders = nextProviders.map((provider) =>
				provider.id === targetId ? buildProviderFromBackup(entry, targetId) : provider,
			);
			nextEntries = nextEntries.filter((model) => model.providerId !== targetId);
			overwrittenCount++;
		} else {
			targetId = createUniqueId(usedProviderIds, 'prov-', context.idFactory);
			nextProviders.push(buildProviderFromBackup(entry, targetId));
			addedCount++;
		}
		for (const model of entry.models) {
			nextEntries.push(buildEntryFromBackup(model, createUniqueId(usedModelIds, 'm-', context.idFactory), targetId));
		}
		if (entry.policy !== undefined) {
			nextPolicies[targetId] = { ...entry.policy };
		}
		if (preview.requiresCredentials) {
			credentialsNeededCount++;
		}
	});

	return {
		providers: nextProviders,
		entries: nextEntries,
		policies: nextPolicies,
		defaultModel: nextDefaultModel,
		addedCount,
		overwrittenCount,
		skippedCount,
		credentialsNeededCount,
		hasChanges: addedCount + overwrittenCount > 0,
	};
}
