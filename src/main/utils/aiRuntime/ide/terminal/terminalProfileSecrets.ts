/**
 * 终端 Profile 密码存取服务（纯服务层）。
 *
 * 基于 Electron safeStorage 加密存储终端 Profile 的密码；
 * 同时维护运行期内存缓存，磁盘文件仅存加密后的密文。
 */

import { app, safeStorage } from 'electron';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

// 密码存储文件结构
type SecretStoreShape = {
	passwords?: Record<string, string>;
};

// 运行期内存密码缓存
const runtimePasswords = new Map<string, string>();

// 获取密码存储文件路径（userData/ide-async/terminal-profile-secrets.json）
function getSecretsFilePath(): string {
	return path.join(app.getPath('userData'), 'ide-async', 'terminal-profile-secrets.json');
}

// 读取密码存储文件；不存在或解析失败时返回空对象
function readSecretStore(): SecretStoreShape {
	const filePath = getSecretsFilePath();
	if (!existsSync(filePath)) {
		return {};
	}
	try {
		return JSON.parse(readFileSync(filePath, 'utf8')) as SecretStoreShape;
	} catch {
		return {};
	}
}

// 写入密码存储文件
function writeSecretStore(store: SecretStoreShape): void {
	const filePath = getSecretsFilePath();
	mkdirSync(path.dirname(filePath), { recursive: true });
	writeFileSync(filePath, JSON.stringify(store, null, 2), 'utf8');
}

// 加密密码：safeStorage 可用时加密，否则回退为 base64 明文
function encodeSecret(secret: string): string {
	try {
		if (safeStorage.isEncryptionAvailable()) {
			return `safe:${safeStorage.encryptString(secret).toString('base64')}`;
		}
	} catch {
		/* 加密不可用时回退明文 */
	}
	return `plain:${Buffer.from(secret, 'utf8').toString('base64')}`;
}

// 解密密码；不支持的格式或解密失败返回 null
function decodeSecret(encoded: string): string | null {
	try {
		if (encoded.startsWith('safe:')) {
			const buffer = Buffer.from(encoded.slice(5), 'base64');
			return safeStorage.decryptString(buffer);
		}
		if (encoded.startsWith('plain:')) {
			return Buffer.from(encoded.slice(6), 'base64').toString('utf8');
		}
		return Buffer.from(encoded, 'base64').toString('utf8');
	} catch {
		return null;
	}
}

// 判断指定 Profile 是否已保存密码
export function hasTerminalProfilePassword(profileId: string): boolean {
	if (!profileId.trim()) {
		return false;
	}
	const store = readSecretStore();
	return Boolean(store.passwords?.[profileId]);
}

// 获取指定 Profile 的密码（优先内存缓存，其次磁盘密文解密）
export function getTerminalProfilePassword(profileId: string): string | null {
	if (!profileId.trim()) {
		return null;
	}
	const runtime = runtimePasswords.get(profileId);
	if (runtime) {
		return runtime;
	}
	const encoded = readSecretStore().passwords?.[profileId];
	return encoded ? decodeSecret(encoded) : null;
}

// 仅设置运行期内存密码（不落盘）
export function setTerminalProfileRuntimePassword(profileId: string, password: string): boolean {
	if (!profileId.trim() || !password) {
		return false;
	}
	runtimePasswords.set(profileId, password);
	return true;
}

// 设置 Profile 密码：写内存缓存并加密落盘
export function setTerminalProfilePassword(profileId: string, password: string): boolean {
	if (!profileId.trim() || !password) {
		return false;
	}
	runtimePasswords.set(profileId, password);
	const store = readSecretStore();
	store.passwords = {
		...(store.passwords || {}),
		[profileId]: encodeSecret(password),
	};
	writeSecretStore(store);
	return true;
}

// 清除指定 Profile 的密码（内存与磁盘）
export function clearTerminalProfilePassword(profileId: string): boolean {
	if (!profileId.trim()) {
		return false;
	}
	runtimePasswords.delete(profileId);
	const store = readSecretStore();
	if (!store.passwords?.[profileId]) {
		return false;
	}
	delete store.passwords[profileId];
	writeSecretStore(store);
	return true;
}
