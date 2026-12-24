/**
 * pluginDirSnapshot — 单插件目录清单快照（清单原文 + 安装元数据 + 完整性结论）。
 *
 * 插件列表、运行态贡献与市场 installs 关联会分别扫描同一批插件目录；
 * 各扫描各自定位清单、读 JSON、解析 legacy 清单并重复做完整性校验。
 * 本模块以「目录 + 清单/元数据文件戳」为键缓存单目录快照，使三处扫描共享一次解析结果。
 *
 * 指纹只使用 stat（路径 + mtime + size），不读文件内容；文件戳变化即重建快照，
 * 保证清单/元数据被外部修改后不会复用陈旧结果。
 */
import fs from 'node:fs';
import path from 'node:path';

import { parsePluginManifest, type ParsedPluginManifest } from './pluginCore';
import {
  claudePluginManifestCandidatePaths,
  codexPluginManifestCandidatePaths,
  isLegacyYunaManifestPath,
  pluginManifestCandidatePaths,
  readJsonFile,
  readYunaPluginInstallMetaSync,
  readCordisPackageMetaSync,
  resolveClaudePluginManifestPathSync,
  resolveCodexPluginManifestPathSync,
  resolvePluginManifestPathSync,
  YUNA_PLUGIN_META_FILE,
  type CordisPackageMeta,
  type YunaPluginInstallMeta,
} from './pluginFs';
import { computePluginFingerprintSync, verifyInstalledPluginIntegrity } from './pluginIntegrityCore';
import { getPluginDiscoveryVersion } from './pluginDiscoveryVersion';

/** 单插件目录快照 */
export interface PluginDirSnapshot {
  /** 规范化插件目录 */
  dir: string;
  /** 目录指纹（清单/元数据文件戳） */
  fingerprint: string;
  /** 生成该快照时的插件发现版本（用于同代际快速命中） */
  discoveryVersion: number;
  /** 定位到的清单路径（未识别为插件时为 null） */
  manifestPath: string | null;
  /** 是否自有 async.plugin.json 格式 */
  isLegacyManifest: boolean;
  /** 清单原文（读不到为 null） */
  rawManifest: Record<string, unknown> | null;
  /** 自有格式解析结果（非自有格式或解析失败为 null） */
  legacyParsed: ParsedPluginManifest | null;
  /** 安装元数据（缺失为 null） */
  installMeta: YunaPluginInstallMeta | null;
  /** 完整性锁定是否通过（无锁定时为 true） */
  integrityOk: boolean;
  /** claude 生态清单原文（读不到为 null） */
  claudeManifest: Record<string, unknown> | null;
  /** codex 生态清单原文（读不到为 null） */
  codexManifest: Record<string, unknown> | null;
  /** cordis 插件包元数据（无清单文件的能力插件形态；非该形态为 null） */
  cordisPackage: CordisPackageMeta | null;
}

import { getSharedPluginState } from './sharedPluginState';

/** 快照缓存条目 */
interface PluginDirSnapshotCacheEntry {
  /** 快照值 */
  snapshot: PluginDirSnapshot;
  /** 最后访问序号（LRU 淘汰依据） */
  lastAccess: number;
}

/** 快照缓存上限（覆盖大型插件集，超出淘汰最久未用条目） */
const MAX_CACHED_PLUGIN_DIRS = 512;

/** 快照缓存、访问序号与统计（跨 chunk 共享单例：写入侧失效必须对所有读取副本可见） */
const dirSnapshotState = getSharedPluginState('pluginDirSnapshot.state', () => ({
  /** 快照缓存表（键为规范化插件目录） */
  snapshotCache: new Map<string, PluginDirSnapshotCacheEntry>(),
  /** 快照访问序号 */
  accessCounter: 0,
  /** 快照统计（供诊断与测试） */
  snapshotStats: { misses: 0, hits: 0, diskReads: 0, fingerprintReads: 0 },
}));
const snapshotCache = dirSnapshotState.snapshotCache;
const snapshotStats = dirSnapshotState.snapshotStats;

/** 读取快照统计（只读快照） */
export function getPluginDirSnapshotStats(): {
  misses: number;
  hits: number;
  diskReads: number;
  fingerprintReads: number;
} {
  return { ...snapshotStats };
}

/** 失效单个插件目录快照（元数据/清单被本进程写入后调用，避免依赖文件戳粒度） */
export function invalidatePluginDirSnapshot(pluginDir: string): void {
  snapshotCache.delete(normalizeDir(pluginDir));
}

/** 复位快照缓存与统计（测试专用） */
export function resetPluginDirSnapshotCacheForTest(): void {
  snapshotCache.clear();
  snapshotStats.misses = 0;
  snapshotStats.hits = 0;
  snapshotStats.diskReads = 0;
  snapshotStats.fingerprintReads = 0;
  dirSnapshotState.accessCounter = 0;
}

/** 规范化缓存键（Windows 大小写不敏感） */
function normalizeDir(dir: string): string {
  const resolved = path.resolve(dir);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** 读取单路径文件戳（缺失记为 missing） */
function statStamp(target: string): string {
  try {
    const stat = fs.statSync(target);
    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return 'missing';
  }
}

/**
 * 构建目录指纹：目录内容指纹（mtime + size，覆盖清单与技能文件）+ 清单候选 + 安装元数据。
 *
 * 内容指纹用于完整性失效（任一文件变化都要重建快照）；清单候选与元数据补充
 * 「新增更高优先级清单」「停用状态变化」等不改变文件内容指纹的场景。
 */
function buildFingerprint(dir: string): string {
  snapshotStats.fingerprintReads += 1;
  const candidates = [
    ...pluginManifestCandidatePaths(dir),
    ...claudePluginManifestCandidatePaths(dir),
    ...codexPluginManifestCandidatePaths(dir),
    path.join(dir, YUNA_PLUGIN_META_FILE),
    // info cordis 插件包以 package.json 为声明源，纳入指纹避免入口变化后复用旧快照
    path.join(dir, 'package.json'),
  ];
  let contentStamp = 'missing';
  try {
    contentStamp = computePluginFingerprintSync(dir);
  } catch {
    // info 目录不可读按缺失指纹处理，后续读取自然降级
  }
  const parts = [statStamp(dir), contentStamp];
  for (const candidate of candidates) {
    parts.push(statStamp(candidate));
  }
  return parts.join('|');
}

/** 读取清单原文（非对象/损坏返回 null） */
function readManifestRaw(manifestPath: string | null): Record<string, unknown> | null {
  if (!manifestPath) {
    return null;
  }
  snapshotStats.diskReads += 1;
  return readJsonFile<Record<string, unknown>>(manifestPath);
}

/**
 * 读取单插件目录快照（带缓存）。
 *
 * 同一目录在文件戳未变化时复用上次的清单解析、安装元数据与完整性结论；
 * 文件戳变化后重新定位与读取，保证外部修改清单/元数据后结果立即更新。
 * 调用方已持有当前发现代际时可通过选项跳过同代际内的全目录指纹校验。
 */
export function readPluginDirSnapshotSync(
  pluginDir: string,
  options?: { discoveryVersion?: number },
): PluginDirSnapshot {
  const dir = path.resolve(pluginDir);
  const discoveryVersion = getPluginDiscoveryVersion();
  const key = normalizeDir(dir);
  const cached = snapshotCache.get(key);
  if (
    cached &&
    options?.discoveryVersion !== undefined &&
    options.discoveryVersion === discoveryVersion &&
    cached.snapshot.discoveryVersion === discoveryVersion
  ) {
    dirSnapshotState.accessCounter += 1;
    cached.lastAccess = dirSnapshotState.accessCounter;
    snapshotStats.hits += 1;
    return cached.snapshot;
  }
  const fingerprint = buildFingerprint(dir);
  if (cached && cached.snapshot.fingerprint === fingerprint) {
    dirSnapshotState.accessCounter += 1;
    cached.lastAccess = dirSnapshotState.accessCounter;
    snapshotStats.hits += 1;
    if (cached.snapshot.discoveryVersion !== discoveryVersion) {
      cached.snapshot = { ...cached.snapshot, discoveryVersion };
    }
    return cached.snapshot;
  }
  snapshotStats.misses += 1;
  const manifestPath = resolvePluginManifestPathSync(dir);
  const isLegacyManifest = Boolean(manifestPath && isLegacyYunaManifestPath(manifestPath));
  const rawManifest = readManifestRaw(manifestPath);
  let legacyParsed: ParsedPluginManifest | null = null;
  if (isLegacyManifest && rawManifest) {
    legacyParsed = parsePluginManifest(path.basename(dir), JSON.stringify(rawManifest));
  }
  const installMeta = readYunaPluginInstallMetaSync(dir);
  const integrityOk = verifyInstalledPluginIntegrity(dir, installMeta?.digest);
  const claudePath = isLegacyManifest ? null : resolveClaudePluginManifestPathSync(dir);
  const codexPath = isLegacyManifest ? null : resolveCodexPluginManifestPathSync(dir);
  // info 与主清单同一文件时复用原文，避免同目录清单被重复读取
  const claudeManifest = claudePath === manifestPath ? rawManifest : readManifestRaw(claudePath);
  const codexManifest = codexPath === manifestPath ? rawManifest : readManifestRaw(codexPath);
  // info 无任何清单文件时探测 cordis 插件包形态（能力插件标准发布形态）
  const cordisPackage = manifestPath ? null : readCordisPackageMetaSync(dir);
  const snapshot: PluginDirSnapshot = {
    dir,
    fingerprint,
    discoveryVersion,
    manifestPath,
    isLegacyManifest,
    rawManifest,
    legacyParsed,
    installMeta,
    integrityOk,
    claudeManifest,
    codexManifest,
    cordisPackage,
  };
  dirSnapshotState.accessCounter += 1;
  snapshotCache.set(key, { snapshot, lastAccess: dirSnapshotState.accessCounter });
  // info 有界缓存：超过上限淘汰最久未使用条目
  while (snapshotCache.size > MAX_CACHED_PLUGIN_DIRS) {
    let oldestKey: string | null = null;
    let oldestAccess = Number.POSITIVE_INFINITY;
    for (const [candidateKey, entry] of snapshotCache) {
      if (entry.lastAccess < oldestAccess) {
        oldestAccess = entry.lastAccess;
        oldestKey = candidateKey;
      }
    }
    if (!oldestKey) {
      break;
    }
    snapshotCache.delete(oldestKey);
  }
  return snapshot;
}

/**
 * 按当前插件发现代际读取目录快照。
 *
 * 同一代际内命中缓存时不再递归扫描目录指纹；安装、卸载、启停、刷新或文件监听
 * 递增发现版本后，下一次读取重新校验指纹并按需重建快照。
 *
 * @param pluginDir 插件目录
 * @returns 插件目录快照
 */
export function readPluginDirSnapshotForDiscovery(pluginDir: string): PluginDirSnapshot {
  return readPluginDirSnapshotSync(pluginDir, {
    discoveryVersion: getPluginDiscoveryVersion(),
  });
}
