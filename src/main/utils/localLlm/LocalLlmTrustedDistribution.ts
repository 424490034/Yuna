/**
 * 本地 LLM 受信分发清单资源的解析与加载。
 *
 * 分发清单随应用分发：开发态位于 app.getAppPath()/resources/local-llm/module-distribution.json，
 * 打包态位于 process.resourcesPath/resources/local-llm/module-distribution.json。
 * 资源缺失、非法或读取失败时返回 null，不影响宿主启动。
 */

import { readFileSync } from 'node:fs';
import {
  LOCAL_LLM_ARCHS,
  LOCAL_LLM_MODULE_ID_REGEX,
  LOCAL_LLM_MODULE_VERSION_REGEX,
  LOCAL_LLM_PLATFORMS,
  isLocalLlmSha256,
  isSafeLocalLlmRelativePath,
  type LocalLlmArch,
  type LocalLlmPlatform,
} from '../../../shared/localLlm/contracts';
import {
  LOCAL_LLM_MODULE_DISTRIBUTION_SCHEMA_VERSION,
  type LocalLlmModuleDistribution,
  type LocalLlmModuleDistributionEntry,
  type LocalLlmModuleDistributionFile,
} from './LocalLlmModuleDistribution';

// 受信分发清单在资源目录中的相对位置
const LOCAL_LLM_DISTRIBUTION_RELATIVE_PATH = [
  'resources',
  'local-llm',
  'module-distribution.json',
] as const;

// 分发清单允许的最大字节数，避免误读超大文件
const MAX_DISTRIBUTION_FILE_BYTES = 512 * 1024;

// 分发条目的最大数量
const MAX_DISTRIBUTION_ENTRY_COUNT = 64;

// 单条分发条目允许的最大文件数
const MAX_DISTRIBUTION_FILE_COUNT = 256;

// 解析受信分发清单路径的输入
export interface ResolveLocalLlmDistributionPathInput {
  // 应用根目录，对应 app.getAppPath()
  appPath: string;
  // 是否处于打包态
  isPackaged: boolean;
  // 打包后的资源根目录，对应 process.resourcesPath
  resourcesPath?: string;
}

// 读取受信分发清单的输入
export interface LoadLocalLlmTrustedDistributionOptions {
  // 分发清单绝对路径
  filePath: string;
  // 可注入的文件读取实现，默认同步读取
  readFile?: (filePath: string) => string;
}

// 按应用运行时信息加载受信分发清单的输入
export interface LoadLocalLlmTrustedDistributionFromAppOptions
  extends ResolveLocalLlmDistributionPathInput {
  // 可注入的文件读取实现
  readFile?: (filePath: string) => string;
}

// 判断运行时值是否为普通对象
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 判断对象只包含允许的字段
function hasOnlyFields(record: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(record).every((field) => allowed.includes(field));
}

// 判断值是否为允许的 http(s) URL 且不含内嵌凭据
function isAllowedDistributionUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return false;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return false;
    }
    return url.username.length === 0 && url.password.length === 0;
  } catch {
    return false;
  }
}

// 校验并复制单个分发条目
function parseDistributionEntry(value: unknown): LocalLlmModuleDistributionEntry | null {
  if (!isPlainRecord(value)) {
    return null;
  }
  if (!hasOnlyFields(value, ['moduleId', 'moduleVersion', 'platform', 'arch', 'files'])) {
    return null;
  }
  if (typeof value.moduleId !== 'string' || !LOCAL_LLM_MODULE_ID_REGEX.test(value.moduleId)) {
    return null;
  }
  if (
    typeof value.moduleVersion !== 'string' ||
    !LOCAL_LLM_MODULE_VERSION_REGEX.test(value.moduleVersion)
  ) {
    return null;
  }
  if (
    typeof value.platform !== 'string' ||
    !(LOCAL_LLM_PLATFORMS as readonly string[]).includes(value.platform)
  ) {
    return null;
  }
  if (
    typeof value.arch !== 'string' ||
    !(LOCAL_LLM_ARCHS as readonly string[]).includes(value.arch)
  ) {
    return null;
  }
  if (!Array.isArray(value.files) || value.files.length === 0) {
    return null;
  }
  if (value.files.length > MAX_DISTRIBUTION_FILE_COUNT) {
    return null;
  }
  const seenPaths = new Set<string>();
  const files: LocalLlmModuleDistributionFile[] = [];
  for (const rawFile of value.files) {
    if (!isPlainRecord(rawFile)) {
      return null;
    }
    if (!hasOnlyFields(rawFile, ['path', 'sha256', 'urls'])) {
      return null;
    }
    if (
      typeof rawFile.path !== 'string' ||
      !isSafeLocalLlmRelativePath(rawFile.path) ||
      seenPaths.has(rawFile.path)
    ) {
      return null;
    }
    if (typeof rawFile.sha256 !== 'string' || !isLocalLlmSha256(rawFile.sha256)) {
      return null;
    }
    if (
      !Array.isArray(rawFile.urls) ||
      rawFile.urls.length === 0 ||
      !rawFile.urls.every((item) => isAllowedDistributionUrl(item))
    ) {
      return null;
    }
    seenPaths.add(rawFile.path);
    files.push({
      path: rawFile.path,
      sha256: rawFile.sha256,
      urls: rawFile.urls.map((url) => String(url)),
    });
  }
  return {
    moduleId: value.moduleId,
    moduleVersion: value.moduleVersion,
    platform: value.platform as LocalLlmPlatform,
    arch: value.arch as LocalLlmArch,
    files,
  };
}

// 校验并规范化受信分发清单对象
export function parseLocalLlmModuleDistribution(input: unknown): LocalLlmModuleDistribution | null {
  if (!isPlainRecord(input)) {
    return null;
  }
  if (!hasOnlyFields(input, ['schemaVersion', 'entries'])) {
    return null;
  }
  if (input.schemaVersion !== LOCAL_LLM_MODULE_DISTRIBUTION_SCHEMA_VERSION) {
    return null;
  }
  if (!Array.isArray(input.entries) || input.entries.length > MAX_DISTRIBUTION_ENTRY_COUNT) {
    return null;
  }
  const seenTargets = new Set<string>();
  const entries: LocalLlmModuleDistributionEntry[] = [];
  for (const rawEntry of input.entries) {
    const entry = parseDistributionEntry(rawEntry);
    if (!entry) {
      return null;
    }
    const targetKey = `${entry.moduleId}@${entry.moduleVersion}:${entry.platform}:${entry.arch}`;
    if (seenTargets.has(targetKey)) {
      return null;
    }
    seenTargets.add(targetKey);
    entries.push(entry);
  }
  return {
    schemaVersion: LOCAL_LLM_MODULE_DISTRIBUTION_SCHEMA_VERSION,
    entries,
  };
}

// 按应用运行时信息解析受信分发清单的绝对路径
export function resolveLocalLlmTrustedDistributionPath(
  input: ResolveLocalLlmDistributionPathInput,
): string {
  const root = input.isPackaged
    ? (input.resourcesPath ?? '')
    : input.appPath;
  return [root, ...LOCAL_LLM_DISTRIBUTION_RELATIVE_PATH].join('\\');
}

// 从指定文件加载并校验受信分发清单；任何失败均返回 null
export function loadLocalLlmTrustedDistribution(
  options: LoadLocalLlmTrustedDistributionOptions,
): LocalLlmModuleDistribution | null {
  try {
    const readFile = options.readFile ?? ((filePath: string) => readFileSync(filePath, 'utf8'));
    const text = readFile(options.filePath);
    if (typeof text !== 'string' || text.length === 0 || text.length > MAX_DISTRIBUTION_FILE_BYTES) {
      return null;
    }
    return parseLocalLlmModuleDistribution(JSON.parse(text));
  } catch {
    return null;
  }
}

// 按应用运行时信息加载随包受信分发清单；缺失或非法时返回 null
export function loadLocalLlmTrustedDistributionFromApp(
  input: LoadLocalLlmTrustedDistributionFromAppOptions,
): LocalLlmModuleDistribution | null {
  return loadLocalLlmTrustedDistribution({
    filePath: resolveLocalLlmTrustedDistributionPath(input),
    ...(input.readFile ? { readFile: input.readFile } : {}),
  });
}
