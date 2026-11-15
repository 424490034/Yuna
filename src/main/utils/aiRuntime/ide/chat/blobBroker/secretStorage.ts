/**
 * blobBroker/secretStorage — 自托管上传器令牌的加密落盘与读取。
 *
 * 复用 Electron safeStorage：可用时以 `safe:` 前缀存密文；
 * 不可用时明确失败（不落明文/明码标注），由设置写入方提示用户；
 * 旧版 `plain:` 标注与明文令牌仍可读取，safeStorage 恢复后迁移为密文。
 */

import { safeStorage } from 'electron';
import { aiLogger } from '../../../../logger';

/** safeStorage 密文前缀 */
export const SAFE_SECRET_PREFIX = 'safe:';

/** 旧版降级明文前缀（base64 标注；仅用于读取兼容，不再写入） */
export const PLAIN_SECRET_PREFIX = 'plain:';

/** 令牌加密失败原因 */
export type BlobBrokerSecretError = 'safe-storage-unavailable' | 'encrypt-failed';

/** 编码结果 */
export interface EncodedBlobBrokerSecret {
	/** 可直接落盘的编码值（失败时为空串） */
	value: string;
	/** 是否使用 safeStorage 加密 */
	encrypted: boolean;
	/** 加密失败原因（失败时禁止落盘） */
	error?: BlobBrokerSecretError;
}

/** 设置迁移结果 */
export interface BlobBrokerTokenMigrationResult {
	/** 迁移后的设置根（未变化时与原对象相同） */
	settings: Record<string, unknown>;
	/** 是否发生迁移 */
	changed: boolean;
	/** 迁移失败原因（原值保持不变） */
	error?: BlobBrokerSecretError;
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** safeStorage 是否可用（app ready 后且系统支持） */
export function isBlobBrokerSecretStorageAvailable(): boolean {
	try {
		return (
			typeof safeStorage !== 'undefined' && safeStorage.isEncryptionAvailable()
		);
	} catch {
		return false;
	}
}

/**
 * 加密令牌：safeStorage 可用时加密；不可用或加密失败时返回失败原因，禁止静默落明文。
 * @param raw 明文令牌
 * @returns 编码结果（失败时 value 为空串）
 */
export function encodeBlobBrokerSecret(raw: string): EncodedBlobBrokerSecret {
	if (!raw) {
		return { value: '', encrypted: false };
	}
	if (!isBlobBrokerSecretStorageAvailable()) {
		aiLogger.warn('[blob-broker] safeStorage 不可用，拒绝以明文落盘自托管令牌');
		return { value: '', encrypted: false, error: 'safe-storage-unavailable' };
	}
	try {
		return {
			value: `${SAFE_SECRET_PREFIX}${safeStorage.encryptString(raw).toString('base64')}`,
			encrypted: true,
		};
	} catch {
		aiLogger.warn('[blob-broker] safeStorage 加密失败，拒绝以明文落盘自托管令牌');
		return { value: '', encrypted: false, error: 'encrypt-failed' };
	}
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
		if (!isBlobBrokerSecretStorageAvailable()) {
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
		// info 旧版降级明文：safeStorage 恢复可用时升级为密文，否则明确失败
		const decoded = decodeBlobBrokerSecret(token);
		if (!decoded) {
			return { settings, changed: false, error: 'encrypt-failed' };
		}
		const result = encodeBlobBrokerSecret(decoded);
		if (result.error || !result.value) {
			return { settings, changed: false, error: result.error ?? 'encrypt-failed' };
		}
		encoded = result.value;
		if (encoded === token) {
			return { settings, changed: false };
		}
	} else {
		const result = encodeBlobBrokerSecret(token);
		if (result.error || !result.value) {
			return { settings, changed: false, error: result.error ?? 'encrypt-failed' };
		}
		encoded = result.value;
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
