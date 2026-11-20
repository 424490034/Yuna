/**
 * Tiny 模型目录单条校验核心：字段、路径安全、文件清单、摘要与兼容区间。
 */

import { assertSafeSegment } from './tinyModelCachePathCore';
import { HARD_TINY_MODEL_MAX_BYTES, TINY_MODEL_MANIFEST_VERSION } from './tinyModelCacheTypes';
import { validateTinyModelDownloadManifest } from './tinyModelDownloadManifestCore';
import {
  MAX_TINY_MODEL_CATALOG_TEXT,
  type TinyModelCatalogEntry,
  type TinyModelCatalogIssue,
} from './tinyModelCatalogTypes';
import { compareTinyModelVersions } from './tinyModelCatalogVersionCore';

/**
 * 判断文本是否包含控制字符。
 * @param text 文本
 * @returns 是否包含控制字符
 */
function hasControlCharacter(text: string): boolean {
  for (const character of text) {
    /** 字符编码 */
    const code = character.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * 校验目录文本字段。
 * @param value 原始值
 * @returns 去空白后的文本（非法为 null）
 */
function normalizeCatalogText(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  /** 去空白后的文本 */
  const text = value.trim();
  if (text.length === 0 || text.length > MAX_TINY_MODEL_CATALOG_TEXT || hasControlCharacter(text)) {
    return null;
  }
  return text;
}

/**
 * 校验安全路径段字段。
 * @param value 原始值
 * @param label 字段名
 * @returns 安全路径段（非法为 null）
 */
function normalizeCatalogSegment(value: unknown, label: string): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  try {
    return assertSafeSegment(value, label);
  } catch {
    return null;
  }
}

/**
 * 校验单个目录条目。
 * @param raw 原始条目
 * @param index 条目下标
 * @returns 条目或问题
 */
export function validateTinyModelCatalogEntry(
  raw: unknown,
  index: number,
): { entry: TinyModelCatalogEntry | null; issue: TinyModelCatalogIssue | null } {
  /** 条目字段路径 */
  const basePath = `entries[${index}]`;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      entry: null,
      issue: { path: basePath, code: 'invalid-entry', message: '目录条目不是对象' },
    };
  }
  /** 原始条目对象 */
  const value = raw as Record<string, unknown>;
  /** 安全模型键 */
  const key = normalizeCatalogSegment(value.key, '模型键');
  if (!key) {
    return {
      entry: null,
      issue: { path: `${basePath}.key`, code: 'invalid-entry', message: '模型键非法' },
    };
  }
  /** 安全模型版本 */
  const version = normalizeCatalogSegment(value.version, '模型版本');
  if (!version) {
    return {
      entry: null,
      issue: { path: `${basePath}.version`, code: 'invalid-entry', message: '模型版本非法' },
    };
  }
  /** 展示名称 */
  const displayName = normalizeCatalogText(value.displayName);
  if (!displayName) {
    return {
      entry: null,
      issue: { path: `${basePath}.displayName`, code: 'invalid-entry', message: '展示名称非法' },
    };
  }
  /** 许可证标识 */
  const license = normalizeCatalogText(value.license);
  if (!license) {
    return {
      entry: null,
      issue: { path: `${basePath}.license`, code: 'invalid-entry', message: '许可证标识非法' },
    };
  }
  /** 来源标识 */
  const sourceId = normalizeCatalogSegment(value.sourceId, '来源标识');
  if (!sourceId) {
    return {
      entry: null,
      issue: { path: `${basePath}.sourceId`, code: 'invalid-entry', message: '来源标识非法' },
    };
  }
  if (value.deprecated !== undefined && typeof value.deprecated !== 'boolean') {
    return {
      entry: null,
      issue: { path: `${basePath}.deprecated`, code: 'invalid-entry', message: '弃用标记非法' },
    };
  }
  /** 最低运行时版本 */
  const minRuntimeVersion =
    value.minRuntimeVersion === undefined
      ? undefined
      : normalizeCatalogSegment(value.minRuntimeVersion, '最低运行时版本') ?? undefined;
  if (value.minRuntimeVersion !== undefined && !minRuntimeVersion) {
    return {
      entry: null,
      issue: {
        path: `${basePath}.minRuntimeVersion`,
        code: 'invalid-entry',
        message: '最低运行时版本非法',
      },
    };
  }
  /** 最高运行时版本 */
  const maxRuntimeVersion =
    value.maxRuntimeVersion === undefined
      ? undefined
      : normalizeCatalogSegment(value.maxRuntimeVersion, '最高运行时版本') ?? undefined;
  if (value.maxRuntimeVersion !== undefined && !maxRuntimeVersion) {
    return {
      entry: null,
      issue: {
        path: `${basePath}.maxRuntimeVersion`,
        code: 'invalid-entry',
        message: '最高运行时版本非法',
      },
    };
  }
  if (minRuntimeVersion && maxRuntimeVersion && compareTinyModelVersions(minRuntimeVersion, maxRuntimeVersion) > 0) {
    return {
      entry: null,
      issue: {
        path: `${basePath}.minRuntimeVersion`,
        code: 'invalid-entry',
        message: '兼容版本区间倒置',
      },
    };
  }
  // info 复用清单校验统一处理文件路径、摘要、重复与总量一致性
  /** 文件清单校验结果（下载器要求逐文件摘要） */
  const manifestValidation = validateTinyModelDownloadManifest(
    {
      schemaVersion: TINY_MODEL_MANIFEST_VERSION,
      key,
      version,
      files: value.files,
      totalBytes: value.totalBytes,
    },
    { modelKey: key, version, maxBytes: HARD_TINY_MODEL_MAX_BYTES },
  );
  if (manifestValidation.status !== 'ok' || !manifestValidation.manifest) {
    return {
      entry: null,
      issue: {
        path: basePath,
        code: 'invalid-entry',
        message: manifestValidation.reason ?? '目录文件清单非法',
      },
    };
  }
  return {
    entry: {
      key,
      version,
      displayName,
      totalBytes: manifestValidation.manifest.totalBytes,
      files: manifestValidation.manifest.files.map((file) => ({
        name: file.name,
        bytes: file.bytes,
        sha256: file.sha256 ?? '',
      })),
      license,
      sourceId,
      minRuntimeVersion,
      maxRuntimeVersion,
      deprecated: value.deprecated === true,
    },
    issue: null,
  };
}
