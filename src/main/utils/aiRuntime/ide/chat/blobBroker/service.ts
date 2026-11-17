/**
 * blobBroker/service — 图像外链托管的进程级运行时单例。
 *
 * 职责：读取当前设置、复用同一份缓存/统计存储、按设置变化重建编排器；
 * 向发送链路暴露 decorateMessages，向设置页 RPC 暴露统计与清理。
 */

import { app } from 'electron';
import { join } from 'node:path';
import type { ModelMessage } from 'ai';
import {
	clearProviderRemoteReferenceUnsupported,
	listProviderRemoteReferenceUnsupported,
} from '../../../core/providerRemoteReferenceSupport';
import { BlobBroker, type BlobBrokerDecorateOptions } from './broker';
import { isBlobBrokerSecretStorageAvailable } from './secretStorage';
import { resolveBlobBrokerSettings } from './settings';
import { BlobBrokerStore } from './store';
import type {
	BlobBrokerProviderContext,
	BlobBrokerSettings,
	BlobBrokerStatsSnapshot,
} from './types';

/** 进程级单例挂载键 */
const BLOB_BROKER_SERVICE_KEY = '__yuna_blob_broker_service__';

/** 编排器配置签名（任一配置变化时重建编排器） */
function settingsSignature(settings: BlobBrokerSettings): string {
	return JSON.stringify({
		enabled: settings.enabled,
		priority: settings.priority,
		providerFiles: settings.providerFiles,
		selfHosted: settings.selfHosted,
		cacheCapacityBytes: settings.cacheCapacityBytes,
		ttlHours: settings.ttlHours,
	});
}

/** 存储配置签名（仅容量/TTL 变化时重建缓存，避免设置改动丢缓存） */
function storeSignature(settings: BlobBrokerSettings): string {
	return JSON.stringify({
		cacheCapacityBytes: settings.cacheCapacityBytes,
		ttlHours: settings.ttlHours,
	});
}

/** 解析缓存目录（Electron userData；测试环境回落工作目录） */
function resolveDataDir(): string {
	try {
		return join(app.getPath('userData'), 'yuna-blob-broker');
	} catch {
		return join(process.cwd(), '.yuna-blob-broker');
	}
}

/** 对外暴露的配置摘要（不包含令牌） */
export interface BlobBrokerConfigSummary {
	/** 是否启用 */
	enabled: boolean;
	/** 优先级 */
	priority: string[];
	/** provider files 开关 */
	providerFiles: { openai: boolean; anthropic: boolean };
	/** 自托管端点（令牌不返回） */
	selfHostedEndpoint: string;
	/** 自托管文件字段名 */
	selfHostedFieldName: string;
	/** 缓存容量 */
	cacheCapacityBytes: number;
	/** 缓存 TTL */
	ttlHours: number;
	/** 自托管令牌加密存储是否可用（false 时保存将被拒绝） */
	tokenEncryptionAvailable: boolean;
}

/** 设置页统计响应载荷 */
export interface BlobBrokerStatusPayload {
	/** 统计快照 */
	stats: BlobBrokerStatsSnapshot;
	/** 配置摘要 */
	config: BlobBrokerConfigSummary;
	/** 已标记为不支持远端引用的 provider 身份键 */
	remoteReferenceUnsupported: string[];
}

/** 运行时服务 */
export class BlobBrokerService {
	private readonly dataDir: string;
	private store: BlobBrokerStore;
	private broker: BlobBroker | null = null;
	private brokerSignature = '';
	private storeSignatureValue = '';

	constructor(dataDir: string) {
		this.dataDir = dataDir;
		const settings = resolveBlobBrokerSettings();
		this.store = this.createStore(settings);
		this.storeSignatureValue = storeSignature(settings);
		this.brokerSignature = settingsSignature(settings);
		this.broker = settings.enabled ? new BlobBroker(settings, { store: this.store }) : null;
	}

	/** 创建缓存存储（索引文件固定在数据目录） */
	private createStore(settings: BlobBrokerSettings): BlobBrokerStore {
		return new BlobBrokerStore({
			filePath: join(this.dataDir, 'index.json'),
			cacheCapacityBytes: settings.cacheCapacityBytes,
			ttlMs: settings.ttlHours * 3_600_000,
		});
	}

	/** 按当前设置同步存储与编排器 */
	private sync(): BlobBrokerSettings {
		const settings = resolveBlobBrokerSettings();
		const nextStoreSignature = storeSignature(settings);
		if (nextStoreSignature !== this.storeSignatureValue) {
			// info 容量/TTL 变化才重建存储：先落盘旧缓存，再按新上限/窗口重载
			void this.store.flush();
			this.storeSignatureValue = nextStoreSignature;
			this.store = this.createStore(settings);
			this.broker = null;
			this.brokerSignature = '';
		}
		const nextBrokerSignature = settingsSignature(settings);
		if (nextBrokerSignature !== this.brokerSignature) {
			this.brokerSignature = nextBrokerSignature;
			this.broker = settings.enabled
				? new BlobBroker(settings, { store: this.store })
				: null;
		}
		return settings;
	}

	/**
	 * 改写出站图片为外链引用。
	 * @param messages 发往 provider 的消息序列
	 * @param provider 本轮模型上下文
	 * @returns 改写后的消息序列（关闭/失败时原样返回）
	 */
	async decorateMessages(
		messages: readonly ModelMessage[],
		provider: BlobBrokerProviderContext,
		options?: BlobBrokerDecorateOptions,
	): Promise<ModelMessage[]> {
		const settings = this.sync();
		if (!settings.enabled || !this.broker) {
			return messages as ModelMessage[];
		}
		try {
			return await this.broker.decorateMessages(messages, provider, options);
		} catch {
			return messages as ModelMessage[];
		}
	}

	/** 当前统计与配置摘要 */
	status(): BlobBrokerStatusPayload {
		const settings = this.sync();
		return {
			stats: this.store.stats(),
			config: {
				enabled: settings.enabled,
				priority: [...settings.priority],
				providerFiles: { ...settings.providerFiles },
				selfHostedEndpoint: settings.selfHosted.endpoint,
				selfHostedFieldName: settings.selfHosted.fieldName,
				cacheCapacityBytes: settings.cacheCapacityBytes,
				ttlHours: settings.ttlHours,
				tokenEncryptionAvailable: isBlobBrokerSecretStorageAvailable(),
			},
			remoteReferenceUnsupported: listProviderRemoteReferenceUnsupported(),
		};
	}

	/** 清空缓存条目（先尽力删除 provider 远端文件，统计保留） */
	async clearCache(): Promise<number> {
		this.sync();
		await this.broker?.releaseProviderFiles();
		return this.store.clear();
	}

	/** 清除 provider「不支持远端引用」标记（手动恢复外链改写） */
	clearRemoteReferenceUnsupported(): number {
		return clearProviderRemoteReferenceUnsupported();
	}

	/** 落盘当前状态（诊断/测试使用） */
	async flush(): Promise<void> {
		await this.store.flush();
	}
}

/** 全局容器形状 */
interface BlobBrokerGlobalContainer {
	[BLOB_BROKER_SERVICE_KEY]?: BlobBrokerService;
}

/**
 * 获取进程级图像外链服务单例。
 * @returns 服务实例
 */
export function getBlobBrokerService(): BlobBrokerService {
	const container = globalThis as unknown as BlobBrokerGlobalContainer;
	let service = container[BLOB_BROKER_SERVICE_KEY];
	if (!service) {
		service = new BlobBrokerService(resolveDataDir());
		container[BLOB_BROKER_SERVICE_KEY] = service;
	}
	return service;
}
