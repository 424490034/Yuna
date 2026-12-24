/**
 * Super Agent 模块受信公钥资源的读取与校验。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { SuperAgentTrustedPublicKeys } from './moduleSignature';

// 资源格式版本
export const SUPER_AGENT_TRUSTED_KEYS_VERSION = 1;

// 资源相对位置
const TRUSTED_KEYS_RELATIVE_PATH = ['resources', 'super-agent', 'trusted-keys.json'] as const;

// 资源文件最大字节数
const MAX_BYTES = 256 * 1024;

// 公钥条目
export interface SuperAgentTrustedKeyEntry {
  keyId: string;
  publicKey: string;
}

// 资源结构
export interface SuperAgentTrustedKeysResource {
  version: typeof SUPER_AGENT_TRUSTED_KEYS_VERSION;
  description?: string;
  keys: SuperAgentTrustedKeyEntry[];
}

// 解析资源目录内的公钥文件路径
export function resolveSuperAgentTrustedKeysPath(input: {
  appPath: string;
  isPackaged: boolean;
  resourcesPath?: string;
}): string {
  const root = input.isPackaged && input.resourcesPath ? input.resourcesPath : input.appPath;
  return path.join(root, ...TRUSTED_KEYS_RELATIVE_PATH);
}

// 读取并校验受信公钥资源；非法或缺失返回空表
export function loadSuperAgentTrustedKeysFromApp(input: {
  appPath: string;
  isPackaged: boolean;
  resourcesPath?: string;
}): SuperAgentTrustedPublicKeys {
  const filePath = resolveSuperAgentTrustedKeysPath(input);
  let raw: unknown;
  try {
    const bytes = readFileSync(filePath);
    if (bytes.length > MAX_BYTES) {
      return {};
    }
    raw = JSON.parse(bytes.toString('utf8'));
  } catch {
    return {};
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }
  const record = raw as Record<string, unknown>;
  const allowed = new Set(['version', 'description', 'keys']);
  if (
    Object.keys(record).some((key) => !allowed.has(key)) ||
    record.version !== SUPER_AGENT_TRUSTED_KEYS_VERSION ||
    !Array.isArray(record.keys)
  ) {
    return {};
  }
  const keys: Record<string, string> = {};
  for (const item of record.keys) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return {};
    }
    const entry = item as Record<string, unknown>;
    if (
      Object.keys(entry).some((key) => key !== 'keyId' && key !== 'publicKey') ||
      typeof entry.keyId !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(entry.keyId) ||
      typeof entry.publicKey !== 'string' ||
      entry.publicKey.length === 0 ||
      entry.publicKey.length > 4096 ||
      Object.hasOwn(keys, entry.keyId)
    ) {
      return {};
    }
    keys[entry.keyId] = entry.publicKey;
  }
  return keys;
}
