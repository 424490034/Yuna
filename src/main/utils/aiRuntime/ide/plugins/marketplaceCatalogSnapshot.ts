/**
 * marketplaceCatalogSnapshot — 市场清单解析快照的读取与归一（含 worker 读取回落）。
 *
 * 说明：
 *   - 清单文件戳取 mtime + size，供内存与磁盘缓存判定失效；
 *   - 读盘与 JSON 解析优先在独立 worker 完成，worker 不可用时回落主线程；
 *   - 解析失败保留错误视图，由调用方按快照缓存。
 */
import fs from 'node:fs';
import { spawnWorkerParse } from './marketplaceCatalogWorker';
import { readJsonFile } from './pluginFs';
import { parseMarketplaceCatalogPlugins } from './pluginCatalog';
import { resolveCatalogVersionForEntry } from './pluginCatalogVersion';
import type { MarketplaceManifestData, MarketplacePluginEntry } from './pluginInstall';

/** 单个市场清单的解析快照（与已安装记录无关，可独立缓存） */
export interface MarketplaceCatalogSnapshot {
  /** 清单文件绝对路径 */
  manifestPath: string;
  /** 清单文件戳（mtime + size） */
  stamp: string;
  /** 市场描述 */
  description: string | null;
  /** 归一后的市场条目（已带目录版本解析结果） */
  entries: MarketplacePluginEntry[];
  /** 错误码（正常为 null；读取/解析失败为 marketplace-manifest-unreadable） */
  error: string | null;
}

/**
 * 读取清单文件戳（mtime + size；缺失记为 missing）
 *
 * @param manifestPath 清单文件绝对路径
 * @returns 文件戳字符串
 */
export function getMarketplaceManifestStamp(manifestPath: string): string {
  try {
    const stat = fs.statSync(manifestPath);
    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return 'missing';
  }
}

/**
 * 读取清单原始对象（worker 优先，失败回落主线程读取）
 *
 * @param manifestPath 清单文件绝对路径
 * @param workerReader 可注入的 worker 读取函数（测试用）
 * @returns 清单原始对象；读取/解析失败为 null
 */
export async function readMarketplaceManifestRaw(
  manifestPath: string,
  workerReader: (target: string) => Promise<unknown> = spawnWorkerParse,
): Promise<unknown> {
  try {
    return await workerReader(manifestPath);
  } catch {
    // info worker 异常/解析失败时回落主线程读取，保证市场面板不因线程问题空白
    return readJsonFile<unknown>(manifestPath);
  }
}

/**
 * 构建清单解析快照（失败保留错误视图）
 *
 * @param manifestPath 清单文件绝对路径
 * @param stamp 清单文件戳
 * @param readManifestRaw 清单原始对象读取函数
 * @returns 解析快照
 */
export async function buildMarketplaceCatalogSnapshot(
  manifestPath: string,
  stamp: string,
  readManifestRaw: (target: string) => Promise<unknown>,
): Promise<MarketplaceCatalogSnapshot> {
  try {
    const raw = await readManifestRaw(manifestPath);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('marketplace-manifest-invalid');
    }
    const manifest = raw as MarketplaceManifestData;
    if (!Array.isArray(manifest.plugins)) {
      throw new Error('marketplace-manifest-invalid');
    }
    const catalog = parseMarketplaceCatalogPlugins(manifest.plugins);
    const entries = catalog.plugins.map((item) => {
      // 面板徽章与升级预览共用目录版本解析（清单版本优先于条目版本）
      const resolved = resolveCatalogVersionForEntry({ manifestPath, manifest, entry: item });
      return resolved.version ? { ...item, version: resolved.version } : item;
    });
    const rawDescription = manifest.metadata?.description;
    const description =
      typeof rawDescription === 'string' && rawDescription.trim() ? rawDescription.trim() : null;
    return { manifestPath, stamp, description, entries, error: null };
  } catch {
    return {
      manifestPath,
      stamp,
      description: null,
      entries: [],
      error: 'marketplace-manifest-unreadable',
    };
  }
}
