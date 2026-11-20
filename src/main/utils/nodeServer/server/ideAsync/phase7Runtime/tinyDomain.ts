/**
 * 小模型域 — 默认离线；显式提供目录与来源时执行计划、下载与安全删除。
 */

import path from 'node:path';

import {
  HARD_TINY_MODEL_MAX_BYTES,
  TinyModelCacheError,
} from '../../../../aiRuntime/ide/tiny/tinyModelCacheTypes';
import {
  resolveTinyModelCacheRoot,
} from '../../../../aiRuntime/ide/tiny/tinyModelCachePathCore';
import {
  createTinyModelCatalogService,
} from '../../../../aiRuntime/ide/tiny/tinyModelCatalogServiceCore';
import {
  TinyModelCatalogError,
  type TinyModelCatalogService,
  type TinyModelCatalogSource,
} from '../../../../aiRuntime/ide/tiny/tinyModelCatalogTypes';
import {
  TinyModelDownloadError,
} from '../../../../aiRuntime/ide/tiny/tinyModelDownloadTypes';
import {
  deleteTinyModelVersionManaged,
  listTinyModelVersions,
} from '../../../../aiRuntime/ide/tiny/tinyModelManagerCore';
import {
  Phase7RuntimeDomainError,
  type Phase7DomainAction,
  type Phase7DomainContext,
  type Phase7DomainDefinition,
} from './types';
import {
  isRecord,
  readBoundedNumber,
  readOptionalBoolean,
  readOptionalString,
  readRequiredString,
} from './support';

/** 解析缓存根并拒绝相对路径或 URL */
function readTinyCacheRoot(payload: Record<string, unknown>): string {
  /** 显式缓存根 */
  const configured = readOptionalString(payload, 'cacheRoot');
  if (
    configured &&
    (configured.includes('\0') || configured.includes('://') || !path.isAbsolute(configured))
  ) {
    throw new Phase7RuntimeDomainError('unsafe-input', 'cacheRoot must be an absolute local path');
  }
  return resolveTinyModelCacheRoot({ cacheRoot: configured });
}

/** 读取调用方提供的模型目录对象 */
function readTinyCatalog(payload: Record<string, unknown>): Record<string, unknown> {
  /** 原始目录 */
  const catalog = payload.catalog;
  if (!isRecord(catalog)) {
    throw new Phase7RuntimeDomainError('invalid-payload', 'catalog is required');
  }
  return catalog;
}

/** 读取调用方提供的来源列表 */
function readTinySources(
  payload: Record<string, unknown>,
): TinyModelCatalogSource[] | undefined {
  /** 原始来源列表 */
  const raw = payload.sources;
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (!Array.isArray(raw)) {
    throw new Phase7RuntimeDomainError('invalid-payload', 'sources must be an array');
  }
  /** 校验后的来源列表 */
  const sources: TinyModelCatalogSource[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      throw new Phase7RuntimeDomainError('invalid-payload', 'source must be an object');
    }
    sources.push({
      id: readRequiredString(item, 'id'),
      baseUrl: readRequiredString(item, 'baseUrl'),
    });
  }
  return sources;
}

/** 把 Tiny 服务异常映射为结构化错误 */
function toTinyError(error: unknown): Phase7RuntimeDomainError {
  if (error instanceof Phase7RuntimeDomainError) {
    return error;
  }
  if (error instanceof TinyModelCatalogError) {
    return new Phase7RuntimeDomainError(
      error.code === 'no-source' ? 'disabled' : 'invalid-payload',
      error.message,
    );
  }
  if (error instanceof TinyModelCacheError) {
    return new Phase7RuntimeDomainError('unsafe-input', error.message);
  }
  if (error instanceof TinyModelDownloadError) {
    if (error.code === 'invalid-path') {
      return new Phase7RuntimeDomainError('unsafe-input', error.message);
    }
    if (error.code === 'invalid-manifest' || error.code === 'oversize') {
      return new Phase7RuntimeDomainError('invalid-payload', error.message);
    }
    return new Phase7RuntimeDomainError('domain-error', error.message);
  }
  return new Phase7RuntimeDomainError(
    'domain-error',
    error instanceof Error ? error.message : String(error),
  );
}

/** 创建调用方目录驱动的模型目录服务 */
function createCatalogService(
  payload: Record<string, unknown>,
): TinyModelCatalogService {
  /** 缓存根 */
  const cacheRoot = readTinyCacheRoot(payload);
  /** 校验后的目录 */
  const catalog = readTinyCatalog(payload);
  /** 调用方来源 */
  const sources = readTinySources(payload);
  /** 模型大小上限 */
  const maxBytes = readBoundedNumber(payload, 'maxBytes', 1, HARD_TINY_MODEL_MAX_BYTES);
  return createTinyModelCatalogService({
    cacheRoot,
    catalog,
    ...(sources ? { sources } : {}),
    ...(maxBytes ? { maxBytes } : {}),
  });
}

/** 列出本地小模型版本 */
function readTinyList(context: Phase7DomainContext): Record<string, unknown> {
  /** 解析后的缓存根 */
  const cacheRoot = resolveTinyModelCacheRoot({
    cacheRoot: readOptionalString(context.payload, 'cacheRoot'),
  });
  /** 版本列表结果 */
  const result = listTinyModelVersions({ cacheRoot });
  return { domain: 'tiny', ...result };
}

/** 生成安装或升级计划（不下载） */
function planTiny(context: Phase7DomainContext): Record<string, unknown> {
  try {
    /** 目录服务 */
    const service = createCatalogService(context.payload);
    /** 模型键 */
    const modelKey = readRequiredString(context.payload, 'modelKey');
    /** 指定版本 */
    const version = readOptionalString(context.payload, 'version');
    /** 运行时版本 */
    const runtimeVersion = readOptionalString(context.payload, 'runtimeVersion');
    /** 是否允许弃用版本 */
    const allowDeprecated = readOptionalBoolean(context.payload, 'allowDeprecated');
    /** 计划结果 */
    const plan = service.plan({
      modelKey,
      ...(version ? { version } : {}),
      ...(runtimeVersion ? { runtimeVersion } : {}),
      ...(allowDeprecated !== undefined ? { allowDeprecated } : {}),
    });
    return { domain: 'tiny', plan };
  } catch (error) {
    throw toTinyError(error);
  }
}

/** 从调用方来源下载并安装模型 */
async function downloadTiny(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  try {
    /** 调用方来源 */
    const sources = readTinySources(context.payload);
    if (!sources || sources.length === 0) {
      throw new Phase7RuntimeDomainError(
        'disabled',
        'tiny download requires caller-provided sources',
      );
    }
    /** 目录服务 */
    const service = createCatalogService(context.payload);
    /** 模型键 */
    const modelKey = readRequiredString(context.payload, 'modelKey');
    /** 指定版本 */
    const version = readOptionalString(context.payload, 'version');
    /** 运行时版本 */
    const runtimeVersion = readOptionalString(context.payload, 'runtimeVersion');
    /** 是否允许弃用版本 */
    const allowDeprecated = readOptionalBoolean(context.payload, 'allowDeprecated');
    /** 是否覆盖已就绪版本 */
    const force = readOptionalBoolean(context.payload, 'force');
    /** 下载结果 */
    const result = await service.download({
      modelKey,
      ...(version ? { version } : {}),
      ...(runtimeVersion ? { runtimeVersion } : {}),
      ...(allowDeprecated !== undefined ? { allowDeprecated } : {}),
      ...(force !== undefined ? { force } : {}),
    });
    return { domain: 'tiny', result };
  } catch (error) {
    throw toTinyError(error);
  }
}

/** 安全删除指定模型版本 */
function deleteTiny(context: Phase7DomainContext): Record<string, unknown> {
  /** 缓存根 */
  const cacheRoot = readTinyCacheRoot(context.payload);
  /** 模型键 */
  const modelKey = readRequiredString(context.payload, 'modelKey');
  /** 模型版本 */
  const version = readRequiredString(context.payload, 'version');
  /** 删除结果 */
  const result = deleteTinyModelVersionManaged({ cacheRoot, modelKey, version });
  if (!result.ok && result.reason === 'invalid-path') {
    throw new Phase7RuntimeDomainError(
      'unsafe-input',
      `invalid tiny model path: ${modelKey}@${version}`,
    );
  }
  return { domain: 'tiny', result };
}

/** 小模型域动作表 */
const tinyActions: Record<string, Phase7DomainAction> = {
  status: readTinyList,
  health: readTinyList,
  list: readTinyList,
  plan: planTiny,
  download: downloadTiny,
  delete: deleteTiny,
};

/** 小模型域定义 */
export const tinyDomain: Phase7DomainDefinition = { actions: tinyActions };
