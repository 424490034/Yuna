/**
 * Tiny 模型目录服务核心：宿主侧组装校验后的目录、来源解析、计划与本地下载安装。
 * 目录与来源均由调用方提供；未提供来源时保持离线，仅允许读取已安装缓存。
 */

import { assertSafeSegment } from './tinyModelCachePathCore';
import type { TinyModelManifest } from './tinyModelCacheTypes';
import {
  createTinyModelCatalogPlan,
  listTinyModelCatalogEntries,
  selectCompatibleTinyModelVersion,
} from './tinyModelCatalogCore';
import {
  TinyModelCatalogError,
  type TinyModelCatalogDownloadOptions,
  type TinyModelCatalogEntry,
  type TinyModelCatalogQueryOptions,
  type TinyModelCatalogResolution,
  type TinyModelCatalogService,
  type TinyModelCatalogServiceOptions,
  type TinyModelCatalogServicePlanOptions,
  type TinyModelCatalogSource,
} from './tinyModelCatalogTypes';
import { validateTinyModelCatalog } from './tinyModelCatalogValidationCore';
import { downloadTinyModel } from './tinyModelDownloadCore';

/**
 * 归一化并校验调用方提供的来源列表。
 * @param sources 原始来源列表
 * @returns 来源标识到来源的映射
 */
function normalizeCatalogSources(sources: TinyModelCatalogSource[] | undefined): Map<string, TinyModelCatalogSource> {
  /** 来源标识到来源的映射 */
  const result = new Map<string, TinyModelCatalogSource>();
  for (const raw of sources ?? []) {
    /** 安全来源标识 */
    let id = '';
    try {
      id = assertSafeSegment(raw.id, '来源标识');
    } catch {
      throw new TinyModelCatalogError('invalid-source', `来源标识非法: ${raw.id}`);
    }
    if (result.has(id)) {
      throw new TinyModelCatalogError('invalid-source', `重复的来源标识: ${id}`);
    }
    /** 去空白后的基地址 */
    const baseUrl = raw.baseUrl.trim();
    try {
      /** 解析后的来源地址 */
      const parsed = new URL(baseUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('仅支持 http/https');
      }
      if (parsed.username || parsed.password) {
        throw new Error('来源地址不得包含凭据');
      }
    } catch (error) {
      /** 地址错误说明 */
      const message = error instanceof Error ? error.message : String(error);
      throw new TinyModelCatalogError('invalid-source', `来源地址非法: ${message}`);
    }
    result.set(id, { id, baseUrl });
  }
  return result;
}

/**
 * 将目录条目转换为下载器需要的清单。
 * @param entry 目录条目
 * @returns 下载清单
 */
function buildCatalogManifest(entry: TinyModelCatalogEntry): TinyModelManifest {
  return {
    schemaVersion: 1,
    key: entry.key,
    version: entry.version,
    files: entry.files.map((file) => ({
      name: file.name,
      bytes: file.bytes,
      sha256: file.sha256,
    })),
    totalBytes: entry.totalBytes,
  };
}

/**
 * 创建宿主侧 Tiny 模型目录服务。
 * @param options 服务选项
 * @returns 目录服务
 */
export function createTinyModelCatalogService(options: TinyModelCatalogServiceOptions): TinyModelCatalogService {
  /** 目录校验结果 */
  const validation = validateTinyModelCatalog(options.catalog);
  if (!validation.ok || !validation.catalog) {
    /** 首条问题 */
    const first = validation.issues[0];
    throw new TinyModelCatalogError(
      'invalid-catalog',
      first ? `${first.path}: ${first.message}` : '模型目录非法',
    );
  }
  /** 校验后的目录 */
  const catalog = validation.catalog;
  /** 来源映射 */
  const sources = normalizeCatalogSources(options.sources);

  /**
   * 查询目录条目。
   * @param query 查询选项
   * @returns 条目或 null
   */
  const queryEntry = (query: TinyModelCatalogQueryOptions): TinyModelCatalogEntry | null =>
    selectCompatibleTinyModelVersion(catalog, query).entry;

  return {
    list: () => listTinyModelCatalogEntries(catalog),
    get: (query) => queryEntry(query),
    plan: (planOptions: TinyModelCatalogServicePlanOptions) =>
      createTinyModelCatalogPlan({
        catalog,
        cacheRoot: options.cacheRoot,
        modelKey: planOptions.modelKey,
        version: planOptions.version,
        runtimeVersion: planOptions.runtimeVersion,
        allowDeprecated: planOptions.allowDeprecated,
        maxBytes: planOptions.maxBytes ?? options.maxBytes,
      }),
    resolve: (query) => {
      /** 查询到的条目 */
      const entry = queryEntry(query);
      if (!entry) {
        return null;
      }
      /** 解析到的来源 */
      const source = sources.get(entry.sourceId) ?? null;
      /** 解析结果 */
      const resolution: TinyModelCatalogResolution = {
        entry,
        manifest: buildCatalogManifest(entry),
        source,
        networkAllowed: source !== null,
      };
      return resolution;
    },
    download: async (downloadOptions: TinyModelCatalogDownloadOptions) => {
      /** 查询到的条目 */
      const entry = queryEntry(downloadOptions);
      if (!entry) {
        /** 是否已存在该模型键 */
        const hasModel = catalog.entries.some((item) => item.key === downloadOptions.modelKey);
        throw new TinyModelCatalogError(
          hasModel ? 'unknown-version' : 'unknown-model',
          hasModel ? `目录中不存在可用版本: ${downloadOptions.modelKey}` : `目录中不存在模型: ${downloadOptions.modelKey}`,
        );
      }
      /** 解析到的来源 */
      const source = sources.get(entry.sourceId) ?? null;
      if (!source) {
        /** 离线计划 */
        const plan = createTinyModelCatalogPlan({
          catalog,
          cacheRoot: options.cacheRoot,
          modelKey: entry.key,
          version: entry.version,
          maxBytes: options.maxBytes,
        });
        // info 已就绪版本无需联网，其余场景默认保持离线并拒绝下载
        if (plan.action !== 'none') {
          throw new TinyModelCatalogError('no-source', `未提供可用来源: ${entry.sourceId}`);
        }
      }
      return downloadTinyModel({
        modelKey: entry.key,
        version: entry.version,
        baseUrl: source?.baseUrl ?? '',
        manifest: buildCatalogManifest(entry),
        cacheRoot: options.cacheRoot,
        maxBytes: options.maxBytes,
        concurrency: options.concurrency,
        force: downloadOptions.force,
        signal: downloadOptions.signal,
        onProgress: downloadOptions.onProgress,
      });
    },
  };
}
