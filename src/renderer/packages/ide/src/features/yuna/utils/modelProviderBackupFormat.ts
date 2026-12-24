/**
 * 模型提供商备份格式：导出内容构造、导入校验与 JSON 序列化。
 */

import type { ModelRequestParadigm } from '../../../../../agent-chat/src/types/llmProvider';
import type { ProviderPoliciesSettings, ProviderPolicySetting } from '../../../../../agent-chat/src/types/providerPolicyTypes';
import type {
	CodexAuthRecord,
	ProviderOAuthAuthRecord,
	UserLlmProvider,
	UserModelEntry,
	UserModelTemperatureMode,
} from '../../../../../agent-chat/src/utils/modelCatalog';
import type {
	ProviderIdentityExtraHeader,
	ProviderIdentityPreset,
	ProviderIdentitySettings,
} from '../../../../../agent-chat/src/utils/providerIdentitySettings';
import type { ProviderProxyOverride, ProviderProxyOverrideMode } from '../../../../../../../shared/ide/proxySettings';
import { isPlatformProviderId, providerPolicyKeyOf } from './providerPolicyKey';

/** 备份格式标识 */
export const MODEL_PROVIDER_BACKUP_FORMAT = 'yuna.model-providers' as const;
/** 备份格式版本 */
export const MODEL_PROVIDER_BACKUP_VERSION = 1 as const;
/** 备份文件体积上限（字节） */
export const MODEL_PROVIDER_BACKUP_MAX_BYTES = 10 * 1024 * 1024;
/** 单份备份的提供商数量上限 */
export const MODEL_PROVIDER_BACKUP_MAX_PROVIDERS = 1000;
/** 单个提供商的模型数量上限 */
export const MODEL_PROVIDER_BACKUP_MAX_MODELS = 10000;
/** 备份中 provider 的配置字段 */
export type ModelProviderBackupProvider = Pick<
	UserLlmProvider,
	'displayName' | 'paradigm' | 'baseURL' | 'apiKey' | 'providerIdentity' | 'proxy' | 'codexAuth' | 'oauthAuth'
>;
/** 提供商来源：本地可编辑 / 平台只读 */
export type ModelProviderBackupSource = 'local' | 'platform';
/** 备份中的模型定义（不含运行时 id 与 providerId） */
export interface ModelProviderBackupModel {
	displayName: string;
	requestName: string;
	maxOutputTokens?: number;
	contextWindowTokens?: number;
	temperatureMode?: UserModelTemperatureMode;
	temperature?: number;
	supportsVision?: boolean;
}
/** 单条提供商备份 */
export interface ModelProviderBackupEntry {
	source: ModelProviderBackupSource;
	sourceId: string;
	provider: ModelProviderBackupProvider;
	models: ModelProviderBackupModel[];
	policy?: ProviderPolicySetting;
}
/** 版本化备份文件 */
export interface ModelProviderBackupFileV1 {
	format: typeof MODEL_PROVIDER_BACKUP_FORMAT;
	version: typeof MODEL_PROVIDER_BACKUP_VERSION;
	exportedAt: string;
	includesCredentials: boolean;
	providers: ModelProviderBackupEntry[];
}
/** 导出时的当前设置上下文 */
export interface ModelProviderBackupContext {
	localProviders: readonly UserLlmProvider[];
	localModels: readonly UserModelEntry[];
	localPolicies?: ProviderPoliciesSettings;
	platformProviders: readonly UserLlmProvider[];
	platformModels: readonly UserModelEntry[];
	platformIdentityOverrides?: Record<string, ProviderIdentitySettings>;
	platformProxyOverrides?: Record<string, ProviderProxyOverride>;
	platformPolicies?: ProviderPoliciesSettings;
}
/** 导出选项（入参对象化） */
export interface ModelProviderBackupExportOptions {
	includesCredentials: boolean;
	exportedAt: string;
}
/** 解析结果 */
export type ModelProviderBackupParseResult =
	| { ok: true; backup: ModelProviderBackupFileV1 }
	| { ok: false; error: string };

/** 合法请求范式 */
const PARADIGMS: readonly ModelRequestParadigm[] = ['openai-compatible', 'anthropic', 'gemini'];
/** 合法身份预设 */
const IDENTITY_PRESETS: readonly ProviderIdentityPreset[] = [
	'yuna-default',
	'antigravity',
	'claude-code',
	'codex',
	'opencode',
	'custom',
	'inherit',
];
/** 合法代理模式 */
const PROXY_MODES: readonly ProviderProxyOverrideMode[] = ['inherit', 'none', 'custom'];
/** 合法 OAuth 提供方 */
const OAUTH_PROVIDERS: readonly string[] = ['codex', 'claude', 'antigravity'];
/** 文本长度上限 */
const LIMITS = { name: 500, url: 4096, key: 32768, policy: 4000 } as const;

/** 备份校验失败 */
class ProviderBackupValidationError extends Error {}

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 抛出带字段路径的校验错误 */
function fail(path: string, detail: string): never {
	throw new ProviderBackupValidationError(`${path} ${detail}`);
}

/** 断言字符串长度 */
function readString(
	value: unknown,
	path: string,
	options: { optional?: boolean; max?: number } = {},
): string | undefined {
	if (value === undefined && options.optional === true) {
		return undefined;
	}
	if (typeof value !== 'string') {
		fail(path, '必须是字符串');
	}
	if (options.max !== undefined && value.length > options.max) {
		fail(path, `长度超过 ${options.max}`);
	}
	return value;
}

/** 读取可选有限数字 */
function readOptionalNumber(value: unknown, path: string, options: { integer?: boolean; positive?: boolean } = {}): number | undefined {
	if (value === undefined) {
		return undefined;
	}
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		fail(path, '必须是有限数字');
	}
	if (options.integer && !Number.isInteger(value)) {
		fail(path, '必须是整数');
	}
	if (options.positive && value <= 0) {
		fail(path, '必须大于 0');
	}
	return value;
}

/** 读取可选布尔值 */
function readOptionalBoolean(value: unknown, path: string): boolean | undefined {
	if (value === undefined) {
		return undefined;
	}
	if (typeof value !== 'boolean') {
		fail(path, '必须是布尔值');
	}
	return value;
}

/** 深拷贝 JSON 形状并剔除原型污染键 */
function cloneJsonValue(value: unknown, depth = 0): unknown {
	if (depth > 12) {
		throw new ProviderBackupValidationError('嵌套层级过深');
	}
	if (Array.isArray(value)) {
		return value.map((item) => cloneJsonValue(item, depth + 1));
	}
	if (isRecord(value)) {
		const out: Record<string, unknown> = {};
		for (const [key, item] of Object.entries(value)) {
			if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
				continue;
			}
			out[key] = cloneJsonValue(item, depth + 1);
		}
		return out;
	}
	return value;
}

/** 校验并归一身份设置 */
function readProviderIdentity(raw: unknown, path: string): ProviderIdentitySettings | undefined {
	if (raw === undefined) {
		return undefined;
	}
	if (!isRecord(raw)) {
		fail(path, '必须是对象');
	}
	const out: ProviderIdentitySettings = {};
	if (raw.preset !== undefined) {
		if (typeof raw.preset !== 'string' || !IDENTITY_PRESETS.includes(raw.preset as ProviderIdentityPreset)) {
			fail(`${path}.preset`, '不是受支持的预设');
		}
		out.preset = raw.preset as ProviderIdentityPreset;
	}
	const stringFields = [
		'userAgentProduct',
		'entrypoint',
		'appHeaderName',
		'appHeaderValue',
		'clientAppHeaderName',
		'clientAppValue',
		'sessionHeaderName',
		'systemPromptPrefix',
	] as const;
	for (const field of stringFields) {
		const value = readString(raw[field], `${path}.${field}`, { optional: true, max: LIMITS.url });
		if (value !== undefined) {
			out[field] = value;
		}
	}
	const streamIncludeUsage = readOptionalBoolean(raw.streamIncludeUsage, `${path}.streamIncludeUsage`);
	if (streamIncludeUsage !== undefined) {
		out.streamIncludeUsage = streamIncludeUsage;
	}
	if (raw.extraHeaders !== undefined) {
		if (!Array.isArray(raw.extraHeaders) || raw.extraHeaders.length > 100) {
			fail(`${path}.extraHeaders`, '必须是不超过 100 项的数组');
		}
		const extraHeaders: ProviderIdentityExtraHeader[] = [];
		raw.extraHeaders.forEach((item, index) => {
			const itemPath = `${path}.extraHeaders[${index}]`;
			if (!isRecord(item)) {
				fail(itemPath, '必须是对象');
			}
			extraHeaders.push({
				id: readString(item.id, `${itemPath}.id`, { max: LIMITS.name }) ?? '',
				name: readString(item.name, `${itemPath}.name`, { max: LIMITS.name }) ?? '',
				value: readString(item.value, `${itemPath}.value`, { max: LIMITS.url }) ?? '',
			});
		});
		out.extraHeaders = extraHeaders;
	}
	return out;
}

/** 校验并归一代理覆盖 */
function readProxyOverride(raw: unknown, path: string): ProviderProxyOverride | undefined {
	if (raw === undefined) {
		return undefined;
	}
	if (!isRecord(raw)) {
		fail(path, '必须是对象');
	}
	const out: ProviderProxyOverride = {};
	if (raw.mode !== undefined) {
		if (typeof raw.mode !== 'string' || !PROXY_MODES.includes(raw.mode as ProviderProxyOverrideMode)) {
			fail(`${path}.mode`, '不是受支持的代理模式');
		}
		out.mode = raw.mode as ProviderProxyOverrideMode;
	}
	const url = readString(raw.url, `${path}.url`, { optional: true, max: LIMITS.url });
	if (url !== undefined) {
		out.url = url;
	}
	return out;
}

/** 校验并归一 Codex 凭据 */
function readCodexAuth(raw: unknown, path: string): CodexAuthRecord | undefined {
	if (raw === undefined) {
		return undefined;
	}
	if (!isRecord(raw)) {
		fail(path, '必须是对象');
	}
	const idToken = readString(raw.idToken, `${path}.idToken`, { max: LIMITS.key });
	const accessToken = readString(raw.accessToken, `${path}.accessToken`, { max: LIMITS.key });
	const refreshToken = readString(raw.refreshToken, `${path}.refreshToken`, { max: LIMITS.key });
	const lastRefreshAt = readOptionalNumber(raw.lastRefreshAt, `${path}.lastRefreshAt`);
	if (idToken === undefined || accessToken === undefined || refreshToken === undefined || lastRefreshAt === undefined) {
		fail(path, '缺少必需的凭据字段');
	}
	const out: CodexAuthRecord = { idToken, accessToken, refreshToken, lastRefreshAt };
	const apiKey = readString(raw.apiKey, `${path}.apiKey`, { optional: true, max: LIMITS.key });
	if (apiKey !== undefined) {
		out.apiKey = apiKey;
	}
	const expiresAt = readOptionalNumber(raw.expiresAt, `${path}.expiresAt`);
	if (expiresAt !== undefined) {
		out.expiresAt = expiresAt;
	}
	for (const field of ['accountId', 'planType'] as const) {
		const value = readString(raw[field], `${path}.${field}`, { optional: true, max: LIMITS.name });
		if (value !== undefined) {
			out[field] = value;
		}
	}
	return out;
}

/** 校验并归一 OAuth 凭据 */
function readOauthAuth(raw: unknown, path: string): ProviderOAuthAuthRecord | undefined {
	if (raw === undefined) {
		return undefined;
	}
	if (!isRecord(raw)) {
		fail(path, '必须是对象');
	}
	if (typeof raw.provider !== 'string' || !OAUTH_PROVIDERS.includes(raw.provider)) {
		fail(`${path}.provider`, '不是受支持的 OAuth 提供方');
	}
	const accessToken = readString(raw.accessToken, `${path}.accessToken`, { max: LIMITS.key });
	const refreshToken = readString(raw.refreshToken, `${path}.refreshToken`, { max: LIMITS.key });
	const lastRefreshAt = readOptionalNumber(raw.lastRefreshAt, `${path}.lastRefreshAt`);
	if (accessToken === undefined || refreshToken === undefined || lastRefreshAt === undefined) {
		fail(path, '缺少必需的凭据字段');
	}
	const out = {
		provider: raw.provider as ProviderOAuthAuthRecord['provider'],
		accessToken,
		refreshToken,
		lastRefreshAt,
	} as ProviderOAuthAuthRecord;
	for (const field of ['tokenType', 'idToken', 'accountId', 'planType', 'email', 'projectId'] as const) {
		const value = readString(raw[field], `${path}.${field}`, { optional: true, max: field === 'idToken' ? LIMITS.key : LIMITS.name });
		if (value !== undefined) {
			out[field] = value;
		}
	}
	const expiresAt = readOptionalNumber(raw.expiresAt, `${path}.expiresAt`);
	if (expiresAt !== undefined) {
		out.expiresAt = expiresAt;
	}
	// info OAuth 用量是短期缓存，不属于凭据配置，不随备份恢复
	return out;
}

/** 校验并归一模型定义 */
function readModel(raw: unknown, path: string): ModelProviderBackupModel {
	if (!isRecord(raw)) {
		fail(path, '必须是对象');
	}
	const rawDisplayName = readString(raw.displayName, `${path}.displayName`, { max: LIMITS.name });
	const rawRequestName = readString(raw.requestName, `${path}.requestName`, { max: LIMITS.name });
	if (rawDisplayName === undefined || rawRequestName === undefined) {
		fail(path, '缺少名称字段');
	}
	const requestName = rawRequestName.trim();
	if (!requestName) {
		fail(`${path}.requestName`, '不能为空');
	}
	const displayName = rawDisplayName.trim() || requestName;
	const out: ModelProviderBackupModel = { displayName, requestName };
	const maxOutputTokens = readOptionalNumber(raw.maxOutputTokens, `${path}.maxOutputTokens`, { integer: true, positive: true });
	if (maxOutputTokens !== undefined) {
		out.maxOutputTokens = maxOutputTokens;
	}
	const contextWindowTokens = readOptionalNumber(raw.contextWindowTokens, `${path}.contextWindowTokens`, {
		integer: true,
		positive: true,
	});
	if (contextWindowTokens !== undefined) {
		out.contextWindowTokens = contextWindowTokens;
	}
	if (raw.temperatureMode !== undefined) {
		if (raw.temperatureMode !== 'auto' && raw.temperatureMode !== 'custom') {
			fail(`${path}.temperatureMode`, '不是受支持的温度模式');
		}
		out.temperatureMode = raw.temperatureMode;
	}
	const temperature = readOptionalNumber(raw.temperature, `${path}.temperature`);
	if (temperature !== undefined) {
		if (temperature < 0 || temperature > 2) {
			fail(`${path}.temperature`, '必须在 0 到 2 之间');
		}
		out.temperature = temperature;
	}
	const supportsVision = readOptionalBoolean(raw.supportsVision, `${path}.supportsVision`);
	if (supportsVision !== undefined) {
		out.supportsVision = supportsVision;
	}
	return out;
}

/** 校验并归一策略 */
function readPolicy(raw: unknown, path: string): ProviderPolicySetting | undefined {
	if (raw === undefined) {
		return undefined;
	}
	if (!isRecord(raw)) {
		fail(path, '必须是对象');
	}
	const out: ProviderPolicySetting = {};
	const disabledReason = readString(raw.disabledReason, `${path}.disabledReason`, { optional: true, max: LIMITS.policy });
	const loginWarning = readString(raw.loginWarning, `${path}.loginWarning`, { optional: true, max: LIMITS.policy });
	if (disabledReason?.trim()) {
		out.disabledReason = disabledReason.trim();
	}
	if (loginWarning?.trim()) {
		out.loginWarning = loginWarning.trim();
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

/** 校验单个提供商备份条目 */
function readProviderEntry(raw: unknown, path: string, seenSourceIds: Set<string>): ModelProviderBackupEntry {
	if (!isRecord(raw)) {
		fail(path, '必须是对象');
	}
	if (raw.source !== 'local' && raw.source !== 'platform') {
		fail(`${path}.source`, '必须是 local 或 platform');
	}
	const source = raw.source;
	const sourceId = readString(raw.sourceId, `${path}.sourceId`, { max: LIMITS.name });
	if (sourceId === undefined) {
		fail(`${path}.sourceId`, '缺失');
	}
	if (seenSourceIds.has(sourceId)) {
		fail(`${path}.sourceId`, `重复：${sourceId}`);
	}
	seenSourceIds.add(sourceId);
	if (!isRecord(raw.provider)) {
		fail(`${path}.provider`, '必须是对象');
	}
	const providerRaw = raw.provider;
	const displayName = readString(providerRaw.displayName, `${path}.provider.displayName`, { max: LIMITS.name });
	if (displayName === undefined) {
		fail(`${path}.provider.displayName`, '缺失');
	}
	if (typeof providerRaw.paradigm !== 'string' || !PARADIGMS.includes(providerRaw.paradigm as ModelRequestParadigm)) {
		fail(`${path}.provider.paradigm`, '不是受支持的请求范式');
	}
	const provider: ModelProviderBackupProvider = {
		displayName,
		paradigm: providerRaw.paradigm as ModelRequestParadigm,
	};
	const baseURL = readString(providerRaw.baseURL, `${path}.provider.baseURL`, { optional: true, max: LIMITS.url });
	if (baseURL !== undefined) {
		provider.baseURL = baseURL;
	}
	const apiKey = readString(providerRaw.apiKey, `${path}.provider.apiKey`, { optional: true, max: LIMITS.key });
	if (apiKey !== undefined) {
		provider.apiKey = apiKey;
	}
	const identity = readProviderIdentity(providerRaw.providerIdentity, `${path}.provider.providerIdentity`);
	if (identity !== undefined) {
		provider.providerIdentity = identity;
	}
	const proxy = readProxyOverride(providerRaw.proxy, `${path}.provider.proxy`);
	if (proxy !== undefined) {
		provider.proxy = proxy;
	}
	const codexAuth = readCodexAuth(providerRaw.codexAuth, `${path}.provider.codexAuth`);
	if (codexAuth !== undefined) {
		provider.codexAuth = codexAuth;
	}
	const oauthAuth = readOauthAuth(providerRaw.oauthAuth, `${path}.provider.oauthAuth`);
	if (oauthAuth !== undefined) {
		provider.oauthAuth = oauthAuth;
	}
	if (!Array.isArray(raw.models)) {
		fail(`${path}.models`, '必须是数组');
	}
	if (raw.models.length > MODEL_PROVIDER_BACKUP_MAX_MODELS) {
		fail(`${path}.models`, `数量超过 ${MODEL_PROVIDER_BACKUP_MAX_MODELS}`);
	}
	const models = raw.models.map((item, index) => readModel(item, `${path}.models[${index}]`));
	const policy = readPolicy(raw.policy, `${path}.policy`);
	return { source, sourceId, provider, models, ...(policy ? { policy } : {}) };
}

/** 复制 OAuth 凭据并丢弃短期用量缓存 */
function cloneOAuthAuthForBackup(auth: ProviderOAuthAuthRecord): ProviderOAuthAuthRecord {
	const cloned = cloneJsonValue(auth) as ProviderOAuthAuthRecord;
	delete cloned.usage;
	return cloned;
}

/**
 * 构造可导出的全部提供商备份。
 * 本地与平台来源按顺序拼接；平台覆盖层合并进 provider 字段，平台凭据永不导出。
 */
export function createModelProviderBackup(
	context: ModelProviderBackupContext,
	options: ModelProviderBackupExportOptions,
): ModelProviderBackupFileV1 {
	const providers: ModelProviderBackupEntry[] = [];
	// info 与模型页合并口径一致：本地优先，平台镜像按 provider id / model id 去重
	const localProviderIds = new Set(context.localProviders.map((provider) => provider.id));
	const localModelIds = new Set(context.localModels.map((model) => model.id));
	const allModels = [
		...context.localModels,
		...context.platformModels.filter((model) => !localModelIds.has(model.id)),
	];
	const modelsByProvider = (models: readonly UserModelEntry[], providerId: string): ModelProviderBackupModel[] =>
		models
			.filter((model) => model.providerId === providerId)
			.map((model) => ({
				displayName: model.displayName,
				requestName: model.requestName,
				...(model.maxOutputTokens !== undefined ? { maxOutputTokens: model.maxOutputTokens } : {}),
				...(model.contextWindowTokens !== undefined ? { contextWindowTokens: model.contextWindowTokens } : {}),
				...(model.temperatureMode !== undefined ? { temperatureMode: model.temperatureMode } : {}),
				...(model.temperature !== undefined ? { temperature: model.temperature } : {}),
				...(model.supportsVision !== undefined ? { supportsVision: model.supportsVision } : {}),
			}));
	for (const provider of context.localProviders) {
		// info 平台镜像可能也落在本地持久化列表中，来源仍按 ocp 前缀判定
		const platformManaged = isPlatformProviderId(provider.id);
		const entry: ModelProviderBackupProvider = {
			displayName: provider.displayName,
			paradigm: provider.paradigm,
		};
		if (provider.baseURL !== undefined) entry.baseURL = provider.baseURL;
		const identity = platformManaged
			? context.platformIdentityOverrides?.[provider.id] ?? provider.providerIdentity
			: provider.providerIdentity;
		if (identity !== undefined) entry.providerIdentity = cloneJsonValue(identity) as ProviderIdentitySettings;
		const proxy = platformManaged
			? context.platformProxyOverrides?.[provider.id] ?? provider.proxy
			: provider.proxy;
		if (proxy !== undefined) entry.proxy = cloneJsonValue(proxy) as ProviderProxyOverride;
		if (!platformManaged && options.includesCredentials === true) {
			if (provider.apiKey !== undefined) entry.apiKey = provider.apiKey;
			if (provider.codexAuth !== undefined) entry.codexAuth = cloneJsonValue(provider.codexAuth) as CodexAuthRecord;
			if (provider.oauthAuth !== undefined) {
				entry.oauthAuth = cloneOAuthAuthForBackup(provider.oauthAuth);
			}
		}
		const policyKey = providerPolicyKeyOf(provider);
		const policy = platformManaged
			? context.platformPolicies?.[policyKey] ?? context.localPolicies?.[policyKey]
			: context.localPolicies?.[policyKey] ?? context.platformPolicies?.[policyKey];
		providers.push({
			source: platformManaged ? 'platform' : 'local',
			sourceId: provider.id,
			provider: entry,
			models: modelsByProvider(allModels, provider.id),
			...(policy ? { policy: cloneJsonValue(policy) as ProviderPolicySetting } : {}),
		});
	}
	for (const provider of context.platformProviders) {
		if (localProviderIds.has(provider.id)) {
			continue;
		}
		const entry: ModelProviderBackupProvider = {
			displayName: provider.displayName,
			paradigm: provider.paradigm,
		};
		if (provider.baseURL !== undefined) entry.baseURL = provider.baseURL;
		const identity = context.platformIdentityOverrides?.[provider.id] ?? provider.providerIdentity;
		if (identity !== undefined) entry.providerIdentity = cloneJsonValue(identity) as ProviderIdentitySettings;
		const proxy = context.platformProxyOverrides?.[provider.id] ?? provider.proxy;
		if (proxy !== undefined) entry.proxy = cloneJsonValue(proxy) as ProviderProxyOverride;
		const policyKey = providerPolicyKeyOf(provider);
		const policy = context.platformPolicies?.[policyKey] ?? context.localPolicies?.[policyKey];
		providers.push({
			source: 'platform',
			sourceId: provider.id,
			provider: entry,
			models: modelsByProvider(allModels, provider.id),
			...(policy ? { policy: cloneJsonValue(policy) as ProviderPolicySetting } : {}),
		});
	}
	return {
		format: MODEL_PROVIDER_BACKUP_FORMAT,
		version: MODEL_PROVIDER_BACKUP_VERSION,
		exportedAt: options.exportedAt,
		includesCredentials: options.includesCredentials,
		providers,
	};
}

/**
 * 校验 JSON 值并归一为版本化备份；失败时返回可读错误。
 */
export function parseModelProviderBackup(raw: unknown): ModelProviderBackupParseResult {
	try {
		if (!isRecord(raw)) {
			throw new ProviderBackupValidationError('文件内容无效：顶层必须是 JSON 对象');
		}
		if (raw.format !== MODEL_PROVIDER_BACKUP_FORMAT) {
			fail('format', `字段无效（需要 ${MODEL_PROVIDER_BACKUP_FORMAT}）`);
		}
		if (raw.version !== MODEL_PROVIDER_BACKUP_VERSION) {
			fail('version', '字段不受支持（仅支持 1）');
		}
		if (typeof raw.exportedAt !== 'string' || raw.exportedAt.length === 0 || Number.isNaN(Date.parse(raw.exportedAt))) {
			fail('exportedAt', '必须是合法的日期字符串');
		}
		if (typeof raw.includesCredentials !== 'boolean') {
			fail('includesCredentials', '必须是布尔值');
		}
		if (!Array.isArray(raw.providers)) {
			fail('providers', '必须是数组');
		}
		if (raw.providers.length > MODEL_PROVIDER_BACKUP_MAX_PROVIDERS) {
			fail('providers', `数量超过 ${MODEL_PROVIDER_BACKUP_MAX_PROVIDERS}`);
		}
		const seenSourceIds = new Set<string>();
		const providers = raw.providers.map((item, index) =>
			readProviderEntry(item, `providers[${index}]`, seenSourceIds),
		);
		return {
			ok: true,
			backup: {
				format: MODEL_PROVIDER_BACKUP_FORMAT,
				version: MODEL_PROVIDER_BACKUP_VERSION,
				exportedAt: raw.exportedAt,
				includesCredentials: raw.includesCredentials,
				providers,
			},
		};
	} catch (error) {
		return {
			ok: false,
			error: error instanceof Error ? error.message : '文件格式无效',
		};
	}
}

/** 将备份序列化为带缩进的 UTF-8 JSON 文本 */
export function createModelProviderBackupJson(backup: ModelProviderBackupFileV1): string {
	return JSON.stringify(backup, null, 2);
}
