/**
 * discussionVoiceSecrets — 语音讨论 stt/tts apiKey 的加密落盘与读取。
 *
 * 复用 Electron safeStorage：可用时以 `safe:` 前缀存密文；
 * 不可用时明确失败（不落明文/明码标注），由设置写入方提示用户；
 * 旧版明文与 `plain:` 标注仍可读取，safeStorage 恢复后迁移为密文。
 * 与 blobBroker 自托管令牌相同模式，域不同不共用实现。
 */

import { safeStorage } from 'electron';
import { aiLogger } from '../../../../logger';

/** safeStorage 密文前缀 */
export const DISCUSSION_VOICE_SAFE_PREFIX = 'safe:';

/** 旧版降级明文前缀（base64 标注；仅用于读取兼容，不再写入） */
export const DISCUSSION_VOICE_PLAIN_PREFIX = 'plain:';

/** apiKey 加密失败原因 */
export type DiscussionVoiceSecretError = 'safe-storage-unavailable' | 'encrypt-failed';

/** 编码结果 */
export interface EncodedDiscussionVoiceSecret {
	/** 可直接落盘的编码值（失败时为空串） */
	value: string;
	/** 是否使用 safeStorage 加密 */
	encrypted: boolean;
	/** 加密失败原因（失败时禁止落盘） */
	error?: DiscussionVoiceSecretError;
}

/** 设置迁移结果 */
export interface DiscussionVoiceKeyMigrationResult {
	/** 迁移后的设置根（未变化时与原对象相同） */
	settings: Record<string, unknown>;
	/** 是否发生迁移 */
	changed: boolean;
	/** 迁移失败原因（原值保持不变） */
	error?: DiscussionVoiceSecretError;
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** safeStorage 是否可用（app ready 后且系统支持） */
function isDiscussionVoiceSecretStorageAvailable(): boolean {
	try {
		return (
			typeof safeStorage !== 'undefined' && safeStorage.isEncryptionAvailable()
		);
	} catch {
		return false;
	}
}

/**
 * 加密 apiKey：safeStorage 可用时加密；不可用或加密失败时返回失败原因，禁止静默落明文。
 * @param raw 明文 apiKey
 * @returns 编码结果（失败时 value 为空串）
 */
function encodeDiscussionVoiceSecret(raw: string): EncodedDiscussionVoiceSecret {
	if (!raw) {
		return { value: '', encrypted: false };
	}
	if (!isDiscussionVoiceSecretStorageAvailable()) {
		aiLogger.warn('[discussion-voice] safeStorage 不可用，拒绝以明文落盘 apiKey');
		return { value: '', encrypted: false, error: 'safe-storage-unavailable' };
	}
	try {
		return {
			value: `${DISCUSSION_VOICE_SAFE_PREFIX}${safeStorage.encryptString(raw).toString('base64')}`,
			encrypted: true,
		};
	} catch {
		aiLogger.warn('[discussion-voice] safeStorage 加密失败，拒绝以明文落盘 apiKey');
		return { value: '', encrypted: false, error: 'encrypt-failed' };
	}
}

/**
 * 解密 apiKey：兼容 `safe:` / `plain:` / 旧版明文。
 * @param value 落盘值
 * @returns 明文 apiKey；无法解密时返回空串
 */
export function decodeDiscussionVoiceSecret(value: string): string {
	if (!value) {
		return '';
	}
	if (value.startsWith(DISCUSSION_VOICE_SAFE_PREFIX)) {
		if (!isDiscussionVoiceSecretStorageAvailable()) {
			return '';
		}
		try {
			return safeStorage.decryptString(
				Buffer.from(value.slice(DISCUSSION_VOICE_SAFE_PREFIX.length), 'base64'),
			);
		} catch {
			return '';
		}
	}
	if (value.startsWith(DISCUSSION_VOICE_PLAIN_PREFIX)) {
		try {
			return Buffer.from(
				value.slice(DISCUSSION_VOICE_PLAIN_PREFIX.length),
				'base64',
			).toString('utf8');
		} catch {
			return '';
		}
	}
	return value;
}

/** 语音讨论域内需加密的字段（stt/tts 双侧 apiKey） */
type DiscussionVoiceKeyPath = 'stt' | 'tts';

/** 需加密的子域集合 */
const ENCRYPTED_SUB_DOMAINS: readonly DiscussionVoiceKeyPath[] = ['stt', 'tts'];

/**
 * 解密 discussionVoice 域的 stt/tts apiKey（其余字段原样保留；未命中时返回原引用）。
 * 供主进程消费方（loader）与设置回显消费方使用。
 * @param domain discussionVoice 域原始值
 * @returns apiKey 已解密的域值；非对象入参原样返回
 */
export function decodeDiscussionVoiceSettingsKeys(
	domain: unknown,
): Record<string, unknown> | undefined {
	if (!isRecord(domain)) {
		return domain as Record<string, unknown> | undefined;
	}
	let changed = false;
	const next: Record<string, unknown> = { ...domain };
	for (const sub of ENCRYPTED_SUB_DOMAINS) {
		const section = domain[sub];
		if (!isRecord(section)) {
			continue;
		}
		const key = section.apiKey;
		if (typeof key !== 'string' || key.length === 0) {
			continue;
		}
		const decoded = decodeDiscussionVoiceSecret(key);
		if (decoded !== key) {
			next[sub] = { ...section, apiKey: decoded };
			changed = true;
		}
	}
	return changed ? next : domain;
}

/**
 * 解密设置根中 discussionVoice 域的 apiKey（无该域时返回原引用）。
 * @param settings 设置根快照
 * @returns apiKey 已解密的设置根；入参为 undefined 时原样返回
 */
export function decodeDiscussionVoiceKeysInSettingsRoot(
	settings: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
	if (!settings) {
		return settings;
	}
	const domain = settings.discussionVoice;
	const decoded = decodeDiscussionVoiceSettingsKeys(domain);
	if (decoded === domain) {
		return settings;
	}
	return { ...settings, discussionVoice: decoded };
}

/**
 * 把设置根中 discussionVoice 域的 stt/tts apiKey 迁移为加密形态（已编码值保持不变）。
 * @param settings 设置根
 * @returns 迁移结果；未变化时返回原对象引用
 */
export function encryptDiscussionVoiceKeysInSettings(
	settings: Record<string, unknown>,
): DiscussionVoiceKeyMigrationResult {
	const domain = settings.discussionVoice;
	if (!isRecord(domain)) {
		return { settings, changed: false };
	}
	let changed = false;
	let error: DiscussionVoiceSecretError | undefined;
	const nextDomain: Record<string, unknown> = { ...domain };
	for (const sub of ENCRYPTED_SUB_DOMAINS) {
		const section = domain[sub];
		if (!isRecord(section)) {
			continue;
		}
		const key = section.apiKey;
		if (typeof key !== 'string' || key.length === 0) {
			continue;
		}
		if (key.startsWith(DISCUSSION_VOICE_SAFE_PREFIX)) {
			// info 已加密：safeStorage 暂不可用时保留密文，等待下次可用再解密使用
			continue;
		}
		let decoded = key;
		if (key.startsWith(DISCUSSION_VOICE_PLAIN_PREFIX)) {
			// info 旧版降级明文标注：safeStorage 可用时升级为密文，否则明确失败
			decoded = decodeDiscussionVoiceSecret(key);
			if (!decoded) {
				error = 'encrypt-failed';
				continue;
			}
		}
		const result = encodeDiscussionVoiceSecret(decoded);
		if (result.error || !result.value) {
			error = result.error ?? 'encrypt-failed';
			continue;
		}
		nextDomain[sub] = { ...section, apiKey: result.value };
		changed = true;
	}
	if (!changed) {
		return { settings, changed: false, error };
	}
	return {
		settings: { ...settings, discussionVoice: nextDomain },
		changed: true,
	};
}
