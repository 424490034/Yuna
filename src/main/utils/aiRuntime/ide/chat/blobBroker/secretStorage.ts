/**
 * blobBroker/secretStorage — 自托管上传器令牌的加密落盘与读取。
 *
 * 复用 Electron safeStorage：可用时以 `safe:` 前缀存密文，
 * 不可用时降级为 `plain:` 前缀（base64 标注）并告警；
 * 旧版明文令牌原样兼容，读取时解密，迁移时自动加密。
 */

import { safeStorage } from 'electron';
import { aiLogger } from '../../../../logger';

/** safeStorage 密文前缀 */
export const SAFE_SECRET_PREFIX = 'safe:';

/** 降级明文前缀（base64 标注） */
export const PLAIN_SECRET_PREFIX = 'plain:';

/** 编码结果 */
export interface EncodedBlobBrokerSecret {
	/** 可直接落盘的编码值 */
	value: string;
	/** 是否使用 safeStorage 加密 */
	encrypted: boolean;
}

/** 设置迁移结果 */
export interface BlobBrokerTokenMigrationResult {
	/** 迁移后的设置根（未变化时与原对象相同） */
	settings: Record<string, unknown>;
	/** 是否发生迁移 */
	changed: boolean;
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** safeStorage 是否可用（app ready 后且系统支持） */
function isSafeStorageAvailable(): boolean {
	try {
		return (
			typeof safeStorage !== 'undefined' && safeStorage.isEncryptionAvailable()
		);
	} catch {
		return false;
	}
}

/**
 * 加密令牌：safeStorage 可用时加密，否则降级为带 `plain:` 标注的 base64。
 * @param raw 明文令牌
 * @returns 编码结果
 */
export function encodeBlobBrokerSecret(raw: string): EncodedBlobBrokerSecret {
	if (!raw) {
		return { value: '', encrypted: false };
	}
	if (isSafeStorageAvailable()) {
		try {
			return {
				value: `${SAFE_SECRET_PREFIX}${safeStorage.encryptString(raw).toString('base64')}`,
				encrypted: true,
			};
		} catch {
			aiLogger.warn(
				'[blob-broker] safeStorage 加密失败，自托管令牌降级为明文标记存储',
			);
		}
	} else {
		aiLogger.warn(
			'[blob-broker] safeStorage 不可用，自托管令牌降级为明文标记存储',
		);
	}
	return {
		value: `${PLAIN_SECRET_PREFIX}${Buffer.from(raw, 'utf8').toString('base64')}`,
		encrypted: false,
	};
}

/**
 * 解密令牌：兼容 `safe:` / `plain:` / 旧版明文。
 * @param value 落盘值
 * @returns 明文令牌；无法解密时返回空串
 */
export function decodeBlobBrokerSecret(value: string): string {
	if (!value) {
		return '';
	}
	if (value.startsWith(SAFE_SECRET_PREFIX)) {
		if (!isSafeStorageAvailable()) {
			return '';
		}
		try {
			return safeStorage.decryptString(
				Buffer.from(value.slice(SAFE_SECRET_PREFIX.length), 'base64'),
			);
		} catch {
			return '';
		}
	}
	if (value.startsWith(PLAIN_SECRET_PREFIX)) {
		try {
			return Buffer.from(
				value.slice(PLAIN_SECRET_PREFIX.length),
				'base64',
			).toString('utf8');
		} catch {
			return '';
		}
	}
	return value;
}

/**
 * 把设置根中的自托管令牌迁移为加密形态（已编码值保持不变）。
 * @param settings 设置根（顶层为 agent 域）
 * @returns 迁移结果；未变化时返回原对象引用
 */
export function encryptBlobBrokerSelfHostedTokenInSettings(
	settings: Record<string, unknown>,
): BlobBrokerTokenMigrationResult {
	const agent = settings.agent;
	if (!isRecord(agent)) {
		return { settings, changed: false };
	}
	const blobBroker = agent.blobBroker;
	if (!isRecord(blobBroker)) {
		return { settings, changed: false };
	}
	const selfHosted = blobBroker.selfHosted;
	if (!isRecord(selfHosted)) {
		return { settings, changed: false };
	}
	const token = selfHosted.token;
	if (typeof token !== 'string' || token.length === 0) {
		return { settings, changed: false };
	}

	let encoded: string;
	if (token.startsWith(SAFE_SECRET_PREFIX)) {
		// info 已加密：safeStorage 暂不可用时保留密文，等待下次可用再解密使用
		return { settings, changed: false };
	}
	if (token.startsWith(PLAIN_SECRET_PREFIX)) {
		// info 降级明文：safeStorage 恢复可用时升级为密文
		if (!isSafeStorageAvailable()) {
			return { settings, changed: false };
		}
		const decoded = decodeBlobBrokerSecret(token);
		if (!decoded) {
			return { settings, changed: false };
		}
		encoded = encodeBlobBrokerSecret(decoded).value;
		if (encoded === token) {
			return { settings, changed: false };
		}
	} else {
		encoded = encodeBlobBrokerSecret(token).value;
	}

	return {
		settings: {
			...settings,
			agent: {
				...agent,
				blobBroker: {
					...blobBroker,
					selfHosted: { ...selfHosted, token: encoded },
				},
			},
		},
		changed: true,
	};
}
