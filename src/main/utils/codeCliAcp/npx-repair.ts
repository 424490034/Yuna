// info npx 缓存自愈：识别 npx 缓存损坏特征，清理损坏的 _npx/<hash> 条目以便重装
// info 覆盖两条路径：按 spec 计算的已存在条目，或从 stderr 解析出的 _npx 路径

import { existsSync, rmSync } from 'node:fs';
import { computedNpxCacheEntry, type NpxCacheSpec } from './npx-cache';

// info 修复判定
export interface NpxRepairPlan {
  // info 是否需修复（清理重装）
  shouldRepair: boolean;
  // info 命中的原因（无则空）
  reason?: string;
}

// info 命中即视为损坏的特征（含 npx 缓存路径或完整性错误）
const CORRUPT_PATTERNS: { match: string; reason: string }[] = [
  { match: 'npm error code enoent', reason: 'npx_cache_missing_entry' },
  { match: 'eintegrity', reason: 'npx_cache_integrity' },
  { match: 'cannot find module', reason: 'npx_cache_broken_module' },
  { match: '_npx', reason: 'npx_cache_path_error' },
  { match: 'npm error enotempty', reason: 'npx_cache_dirty' },
];

// info 强损坏信号（须同时命中 _npx 与以下之一，避免误清好缓存）
const STRONG_CORRUPT_SIGNALS = [
  'enoent',
  'could not read package.json',
  'cannot find module',
  'no such file or directory',
];

// info 判定 stderr 是否表明 npx 缓存损坏（宽分类，用于日志）
export function planNpxCacheRepair(stderr: string): NpxRepairPlan {
  if (!stderr) {
    return { shouldRepair: false };
  }
  const lower = stderr.toLowerCase();
  for (const pattern of CORRUPT_PATTERNS) {
    if (lower.includes(pattern.match)) {
      return { shouldRepair: true, reason: pattern.reason };
    }
  }
  return { shouldRepair: false };
}

// info 强损坏信号判定：须命中 _npx 且命中一条强信号（清理前门禁）
export function hasCorruptNpxSignal(stderr: string): boolean {
  if (!stderr) {
    return false;
  }
  const lower = stderr.toLowerCase();
  if (!lower.includes('_npx')) {
    return false;
  }
  return STRONG_CORRUPT_SIGNALS.some((signal) => lower.includes(signal));
}

// info 从 stderr 解析 _npx/<hash> 缓存条目路径（截断于 16 位 hash）
export function findNpxCacheEntryInStderr(stderr: string): string | null {
  const match = /[^\s"'`]*[\\/]_npx[\\/][0-9a-f]{16}/i.exec(stderr);
  return match ? match[0] : null;
}

// info 清理（递归删除）指定缓存条目；缺失时视为已清理
export function clearNpxCacheEntry(entry: string): boolean {
  try {
    rmSync(entry, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

// info 自愈：命中强损坏信号时清理条目（先按 spec 计算，再回退 stderr 解析）；返回已清理路径
export function repairNpxCache(spec: NpxCacheSpec, stderr: string): string | null {
  if (!hasCorruptNpxSignal(stderr)) {
    return null;
  }
  const computed = computedNpxCacheEntry(spec);
  if (computed !== null && existsSync(computed)) {
    return clearNpxCacheEntry(computed) ? computed : null;
  }
  const parsed = findNpxCacheEntryInStderr(stderr);
  if (parsed !== null) {
    return clearNpxCacheEntry(parsed) ? parsed : null;
  }
  return null;
}
