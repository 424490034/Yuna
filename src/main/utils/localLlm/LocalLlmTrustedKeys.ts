/**
 * 本地 LLM 受信公钥资源的解析与加载。
 *
 * 公钥资源随应用分发：开发态位于 app.getAppPath()/resources/local-llm/trusted-keys.json，
 * 打包态位于 process.resourcesPath/resources/local-llm/trusted-keys.json。
 * 资源非法、缺失或读取失败时统一返回空表，绝不抛出异常影响宿主启动。
 */

import { createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LocalLlmTrustedPublicKeys } from './moduleSignature';

// 受信公钥资源支持的格式版本
export const LOCAL_LLM_TRUSTED_KEYS_VERSION = 1;

// 受信公钥资源在资源目录中的相对位置
const LOCAL_LLM_TRUSTED_KEYS_RELATIVE_PATH = ['resources', 'local-llm', 'trusted-keys.json'] as const;

// 受信公钥标识的格式约束：字母数字开头，仅允许点、下划线、连字符，最长 128 字符
export const LOCAL_LLM_TRUSTED_KEY_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

// 受信公钥资源中允许出现的顶层字段
const TRUSTED_KEYS_ROOT_FIELDS = new Set(['version', 'description', 'keys']);

// 受信公钥资源中允许出现的条目字段
const TRUSTED_KEYS_ENTRY_FIELDS = new Set(['keyId', 'publicKey']);

// 保留的对象属性名，避免 keyId 污染原型链
const RESERVED_KEY_IDS = new Set(['__proto__', 'prototype', 'constructor']);

// 资源文件允许的最大字节长度，防止误读超大文件
const MAX_TRUSTED_KEYS_FILE_BYTES = 256 * 1024;

// 说明字段允许的最大长度
const MAX_DESCRIPTION_LENGTH = 500;

// 公钥条目允许的最大数量
const MAX_TRUSTED_KEY_COUNT = 64;

// 单个公钥文本允许的最大长度
const MAX_PUBLIC_KEY_LENGTH = 4096;

// 受信公钥资源文件中的单个公钥条目
export interface LocalLlmTrustedKeyEntry {
  // 验签使用的公钥标识
  keyId: string;
  // Ed25519 公钥：SPKI PEM 文本或 SPKI DER 的 base64 文本
  publicKey: string;
}

// 受信公钥资源文件的 JSON 结构
export interface LocalLlmTrustedKeysResource {
  // 资源格式版本
  version: typeof LOCAL_LLM_TRUSTED_KEYS_VERSION;
  // 可选的说明文本，仅用于开发与发布提示
  description?: string;
  // 受信公钥条目列表
  keys: LocalLlmTrustedKeyEntry[];
}

// 解析受信公钥资源路径的输入
export interface ResolveLocalLlmTrustedKeysPathInput {
  // 应用根目录，对应 app.getAppPath()
  appPath: string;
  // 是否处于打包态
  isPackaged: boolean;
  // 打包后的资源根目录，对应 process.resourcesPath
  resourcesPath?: string;
}

// 读取受信公钥资源的输入
export interface LoadLocalLlmTrustedKeysOptions {
  // 受信公钥资源的绝对路径
  filePath: string;
  // 可注入的文件读取实现，默认使用同步读取，便于测试不触碰真实文件系统
  readFile?: (filePath: string) => string;
}

// 按应用运行时信息加载受信公钥的输入
export interface LoadLocalLlmTrustedKeysFromAppOptions extends ResolveLocalLlmTrustedKeysPathInput {
  // 可注入的文件读取实现
  readFile?: (filePath: string) => string;
}

// 判断运行时值是否为普通对象
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 判断对象只包含允许的字段
function hasOnlyFields(record: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  return Object.keys(record).every((field) => allowed.has(field));
}

// 默认的同步文件读取实现
function defaultReadFile(filePath: string): string {
  return readFileSync(filePath, 'utf8');
}

// 校验并规范化单个公钥文本：仅接受 Ed25519 的 SPKI PEM 或 SPKI DER base64
function readEd25519PublicKeyText(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_PUBLIC_KEY_LENGTH) {
    return null;
  }
  try {
    if (trimmed.startsWith('-----BEGIN')) {
      // 只接受 SPKI 公钥 PEM，显式拒绝私钥 PEM 以免被 createPublicKey 派生为公钥
      if (!trimmed.startsWith('-----BEGIN PUBLIC KEY-----')) {
        return null;
      }
      const keyObject = createPublicKey({ key: trimmed, format: 'pem' });
      return keyObject.asymmetricKeyType === 'ed25519' ? trimmed : null;
    }
    const compact = trimmed.replace(/\s+/g, '');
    if (compact.length === 0) {
      return null;
    }
    const derBytes = Buffer.from(compact, 'base64');
    if (derBytes.length === 0 || derBytes.toString('base64') !== compact) {
      return null;
    }
    const keyObject = createPublicKey({ key: derBytes, format: 'der', type: 'spki' });
    return keyObject.asymmetricKeyType === 'ed25519' ? trimmed : null;
  } catch {
    return null;
  }
}

// 解析受信公钥资源文本；任何结构或内容问题都让整份资源失效并返回空表
export function parseLocalLlmTrustedKeys(text: string): LocalLlmTrustedPublicKeys {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_TRUSTED_KEYS_FILE_BYTES) {
    return {};
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(text);
  } catch {
    return {};
  }
  if (!isPlainRecord(parsedJson) || !hasOnlyFields(parsedJson, TRUSTED_KEYS_ROOT_FIELDS)) {
    return {};
  }
  if (parsedJson.version !== LOCAL_LLM_TRUSTED_KEYS_VERSION) {
    return {};
  }
  if (
    Object.hasOwn(parsedJson, 'description') &&
    (typeof parsedJson.description !== 'string' ||
      parsedJson.description.length > MAX_DESCRIPTION_LENGTH)
  ) {
    return {};
  }
  const entries = parsedJson.keys;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_TRUSTED_KEY_COUNT) {
    return {};
  }
  // 使用无原型对象承载结果，避免 keyId 覆盖对象原型属性
  const trustedPublicKeys = Object.create(null) as Record<string, string>;
  for (const entry of entries) {
    if (!isPlainRecord(entry) || !hasOnlyFields(entry, TRUSTED_KEYS_ENTRY_FIELDS)) {
      return {};
    }
    const keyId = entry.keyId;
    if (
      typeof keyId !== 'string' ||
      !LOCAL_LLM_TRUSTED_KEY_ID_REGEX.test(keyId) ||
      RESERVED_KEY_IDS.has(keyId) ||
      Object.hasOwn(trustedPublicKeys, keyId)
    ) {
      return {};
    }
    const publicKey = readEd25519PublicKeyText(entry.publicKey);
    if (publicKey === null) {
      return {};
    }
    trustedPublicKeys[keyId] = publicKey;
  }
  return trustedPublicKeys;
}

// 按开发态或打包态解析受信公钥资源路径
export function resolveLocalLlmTrustedKeysPath(
  input: ResolveLocalLlmTrustedKeysPathInput,
): string {
  // 打包态优先使用 process.resourcesPath，开发态使用 app.getAppPath()
  const resourceRoot = input.isPackaged && input.resourcesPath ? input.resourcesPath : input.appPath;
  return join(resourceRoot, ...LOCAL_LLM_TRUSTED_KEYS_RELATIVE_PATH);
}

// 读取并解析受信公钥资源，缺失、不可读或非法时返回空表
export function loadLocalLlmTrustedKeys(
  options: LoadLocalLlmTrustedKeysOptions,
): LocalLlmTrustedPublicKeys {
  try {
    const reader = options.readFile ?? defaultReadFile;
    return parseLocalLlmTrustedKeys(reader(options.filePath));
  } catch {
    return {};
  }
}

// 按应用运行时信息定位并加载受信公钥资源，任何失败都返回空表
export function loadLocalLlmTrustedKeysFromApp(
  options: LoadLocalLlmTrustedKeysFromAppOptions,
): LocalLlmTrustedPublicKeys {
  try {
    return loadLocalLlmTrustedKeys({
      filePath: resolveLocalLlmTrustedKeysPath(options),
      readFile: options.readFile,
    });
  } catch {
    return {};
  }
}
