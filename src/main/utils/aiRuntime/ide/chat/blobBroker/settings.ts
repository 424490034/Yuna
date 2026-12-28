/**
 * blobBroker/settings — 图像外链托管设置解析（纯逻辑 + 进程设置读取）。
 *
 * 职责：把 `agent.blobBroker` 设置记录归一化为运行时配置；
 * 非法值统一回落缺省（关闭、缺省优先级、容量 256MB、TTL 168 小时），
 * 解析过程永不抛错，保证发送链路在设置损坏时仍可发送。
 */

import { DEFAULT_BLOB_TTL_HOURS } from '../blobRegistryCore';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../../consts';
import { decodeBlobBrokerSecret } from './secretStorage';
import type {
	BlobBrokerProviderFilesSettings,
	BlobBrokerSelfHostedSettings,
	BlobBrokerSettings,
	BlobBrokerUploaderId,
} from './types';

/** 缺省上传器优先级（匿名公共图床需用户显式加入，默认不启用） */
export const DEFAULT_UPLOADER_PRIORITY: BlobBrokerUploaderId[] = [
	'provider-files',
	'self-hosted',
];

/** 缺省自托管设置 */
export const DEFAULT_SELF_HOSTED: BlobBrokerSelfHostedSettings = {
	endpoint: '',
	token: '',
	fieldName: 'file',
};

/** 缺省 provider files 开关（均开启，实际是否可用由端点判定） */
export const DEFAULT_PROVIDER_FILES: BlobBrokerProviderFilesSettings = {
	openai: true,
	anthropic: true,
};

/** 缺省缓存容量（256MB） */
export const DEFAULT_CACHE_CAPACITY_BYTES = 256 * 1024 * 1024;

/** 缺省设置 */
export const DEFAULT_BLOB_BROKER_SETTINGS: BlobBrokerSettings = {
	enabled: false,
	priority: [...DEFAULT_UPLOADER_PRIORITY],
	providerFiles: { ...DEFAULT_PROVIDER_FILES },
	selfHosted: { ...DEFAULT_SELF_HOSTED },
	cacheCapacityBytes: DEFAULT_CACHE_CAPACITY_BYTES,
	ttlHours: DEFAULT_BLOB_TTL_HOURS,
};

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取正有限整数（0 允许；非法回落缺省） */
function readNonNegativeInt(value: unknown, fallback: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
		return fallback;
	}
	return Math.floor(value);
}

/** 判断上传器标识合法 */
function isUploaderId(value: string): value is BlobBrokerUploaderId {
	return value === 'provider-files' || value === 'self-hosted' || value === 'anonymous';
}

/** 归一化优先级：去非法值、去重；空结果回落缺省 */
export function normalizeUploaderPriority(value: unknown): BlobBrokerUploaderId[] {
	if (!Array.isArray(value)) {
		return [...DEFAULT_UPLOADER_PRIORITY];
	}
	const seen = new Set<BlobBrokerUploaderId>();
	const priority: BlobBrokerUploaderId[] = [];
	for (const item of value) {
		if (typeof item !== 'string' || !isUploaderId(item) || seen.has(item)) {
			continue;
		}
		seen.add(item);
		priority.push(item);
	}
	return priority.length > 0 ? priority : [...DEFAULT_UPLOADER_PRIORITY];
}

/** 归一化 provider files 开关 */
function normalizeProviderFiles(value: unknown): BlobBrokerProviderFilesSettings {
	if (!isRecord(value)) {
		return { ...DEFAULT_PROVIDER_FILES };
	}
	return {
		openai: value.openai !== false,
		anthropic: value.anthropic !== false,
	};
}

/** 归一化自托管设置（token 原样保留，不 trim 掉中间内容） */
function normalizeSelfHosted(value: unknown): BlobBrokerSelfHostedSettings {
	if (!isRecord(value)) {
		return { ...DEFAULT_SELF_HOSTED };
	}
	const endpoint =
		typeof value.endpoint === 'string' ? value.endpoint.trim() : '';
	// info 落盘令牌可能为 safe:/plain: 编码或旧版明文，运行时统一解密后使用
	const token =
		typeof value.token === 'string' ? decodeBlobBrokerSecret(value.token) : '';
	const fieldName =
		typeof value.fieldName === 'string' && value.fieldName.trim().length > 0
			? value.fieldName.trim()
			: DEFAULT_SELF_HOSTED.fieldName;
	return { endpoint, token, fieldName };
}

/**
 * 解析 `agent.blobBroker` 设置记录。
 * @param raw 原始设置记录（未知形状时回落缺省）
 * @returns 归一化后的设置
 */
export function normalizeBlobBrokerSettings(raw: unknown): BlobBrokerSettings {
	if (!isRecord(raw)) {
		return {
			...DEFAULT_BLOB_BROKER_SETTINGS,
			priority: [...DEFAULT_UPLOADER_PRIORITY],
			providerFiles: { ...DEFAULT_PROVIDER_FILES },
			selfHosted: { ...DEFAULT_SELF_HOSTED },
		};
	}
	return {
		enabled: raw.enabled === true,
		priority: normalizeUploaderPriority(raw.priority),
		providerFiles: normalizeProviderFiles(raw.providerFiles),
		selfHosted: normalizeSelfHosted(raw.selfHosted),
		cacheCapacityBytes: readNonNegativeInt(
			raw.cacheCapacityBytes,
			DEFAULT_CACHE_CAPACITY_BYTES,
		),
		ttlHours: readNonNegativeInt(raw.ttlHours, DEFAULT_BLOB_TTL_HOURS),
	};
}

/** 解析入参（注入设置快照供测试使用） */
export interface ResolveBlobBrokerSettingsInput {
	/** 设置快照（顶层为 agent 域） */
	settingsRoot?: Record<string, unknown>;
}

/**
 * 解析进程内图像外链托管设置。
 * @param input 设置快照注入（缺省读 IDE 设置存储）
 * @returns 归一化设置
 */
export function resolveBlobBrokerSettings(
	input?: ResolveBlobBrokerSettingsInput,
): BlobBrokerSettings {
	let root = input?.settingsRoot;
	if (!root) {
		try {
			const stored = getIdeYunaSettingsStore().get(
				StoreStorageKey.IdeYunaSettingsStore,
			) as Record<string, unknown> | undefined;
			root =
				stored && typeof stored === 'object' && !Array.isArray(stored)
					? stored
					: {};
		} catch {
			root = {};
		}
	}
	const agent = root?.agent;
	if (!isRecord(agent)) {
		return normalizeBlobBrokerSettings(undefined);
	}
	return normalizeBlobBrokerSettings(agent.blobBroker);
}
