import path from 'path';
import { v4 as uuidV4 } from 'uuid';
import { BasicsModel } from '../basicsModel';
import { StoreStorageKey } from '../../../../consts';
import {
  LnkDiffResult,
  LnkFiles,
  ScanCacheModel,
  ScanEntry,
} from '../../types/desktopLnk';

class ScanCacheClass extends BasicsModel {
  // 读取扫描缓存，无则返回 null
  getCachedScan(): ScanCacheModel | null {
    return this.getStore<ScanCacheModel>(StoreStorageKey.WindowDesktopScanCache) ?? null;
  }

  // 写入扫描缓存（signature + 富化结果 + 时间戳）
  setCachedScan(cache: ScanCacheModel): void {
    this.setStore<ScanCacheModel>(StoreStorageKey.WindowDesktopScanCache, cache);
  }
}

export const scanCache = new ScanCacheClass();

// 构造待处理骨架：新增/变更项带 path 与 mtime；命中缓存时沿用 id/name 保证前端 id 稳定
function toSkeleton(entry: ScanEntry, cached?: LnkFiles): LnkFiles {
  return {
    lnkPath: entry.path,
    name: cached?.name ?? path.basename(entry.path).replace(/\.lnk$/i, ''),
    iconPath: '',
    id: cached?.id ?? uuidV4(),
    targetPath: '',
    mtimeMs: entry.mtimeMs,
    // 来源以当前扫描为准（旧缓存无 source 字段时补全）
    source: entry.source,
  };
}

// 构建增量 diff：toProcess（新增 + mtime 变更骨架）/ reused（未变化富化）/ removedPaths（缓存中有当前缺失）
export function buildLnkDiff(
  cached: LnkFiles[] | undefined,
  currentEntries: ScanEntry[],
): LnkDiffResult {
  const cachedFiles = cached ?? [];
  const cachedMap = new Map(cachedFiles.map((i) => [i.lnkPath, i]));
  const currentPaths = new Set(currentEntries.map((e) => e.path));
  const toProcess: LnkFiles[] = [];
  const reused: LnkFiles[] = [];
  for (const entry of currentEntries) {
    const hit = cachedMap.get(entry.path);
    if (!hit) {
      toProcess.push(toSkeleton(entry));
    } else if (
      hit.mtimeMs === undefined ||
      Math.round(hit.mtimeMs) === Math.round(entry.mtimeMs)
    ) {
      // 命中且 mtime 一致（或旧数据无 mtime 记录）→ 复用缓存富化数据
      reused.push(hit);
    } else {
      // 命中但 mtime 变更 → 重新解析（保留缓存 id/name）
      toProcess.push(toSkeleton(entry, hit));
    }
  }
  const removedPaths = cachedFiles.map((i) => i.lnkPath).filter((p) => !currentPaths.has(p));
  return { toProcess, reused, removedPaths };
}

// 合并 diff：reused（富化）+ processed（新提取），按 removedPaths 剔除
export function mergeScanResult(diff: LnkDiffResult, processed: LnkFiles[]): LnkFiles[] {
  const removed = new Set(diff.removedPaths);
  return [...diff.reused, ...processed].filter((i) => !removed.has(i.lnkPath));
}