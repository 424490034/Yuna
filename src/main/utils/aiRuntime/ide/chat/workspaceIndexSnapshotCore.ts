/**
 * workspaceIndexSnapshotCore — 工作区文件索引快照序列化与校验纯核心（无 IO）。
 *
 * 快照只记录工作区相对路径、类型与 mtime/size，以及深层目录 mtime 采样：不落绝对路径；
 * 根路径与遍历选项以哈希形式参与命名和校验，避免敏感绝对路径进入可持久化数据。
 * 解析失败、版本不符、指纹不符一律返回 null，由调用方按损坏做安全重建。
 */

import { createHash } from 'node:crypto';

import type { CollectedEntry } from './workspaceWalkCore';

/** 快照结构版本（不兼容变更时递增，旧文件按损坏安全重建） */
export const SNAPSHOT_SCHEMA_VERSION = 1;

/** 快照可用于 warm 加载的最大年龄（毫秒；超龄视为陈旧，安全重建） */
export const DEFAULT_SNAPSHOT_WARM_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/** 深层目录校验不可用时的 warm 年龄上限（毫秒；缩短陈旧窗口） */
export const DEFAULT_SNAPSHOT_DEEP_UNAVAILABLE_MAX_AGE_MS = 30 * 60 * 1000;

/** 深层目录 mtime 采样下限（小仓也保留足够覆盖，控制单次 stat 数量） */
export const MIN_SNAPSHOT_DIR_MTIMES = 64;

/** 深层目录 mtime 采样绝对上限（自适应采样不得超过该值，防大仓把落盘与热加载放大） */
export const MAX_SNAPSHOT_DIR_MTIMES = 512;

/** 采样规模每增加一层深度追加的采样名额（深层树更易发生关闭期间变更） */
const DIR_MTIME_DEPTH_BOOST = 16;

/** 快照条目上限（防超大仓库把索引文件写成无界数据） */
export const MAX_SNAPSHOT_ENTRIES = 80_000;

/** 快照文件字节上限（序列化后超限则不落盘） */
export const MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024;

/** 未来时间容忍度（毫秒；明显晚于当前时间视为时钟异常，按不匹配处理） */
const FUTURE_TOLERANCE_MS = 60_000;

/** 单条快照条目（相对路径 + 类型 + 可选 mtime/size） */
export interface SnapshotEntry {
  /** 工作区相对路径（正斜杠分隔，禁止绝对路径/回退段） */
  rel: string;
  /** 条目类型 */
  type: 'file' | 'dir';
  /** 文件 mtime（毫秒；仅文件且 detail=full 时有值） */
  mtimeMs?: number;
  /** 文件字节大小（仅文件且 detail=full 时有值） */
  size?: number;
}

/** 深层目录 mtime 采样（相对根目录的目录路径 + 保存时 mtime） */
export interface SnapshotDirMtime {
  /** 目录相对路径（正斜杠分隔） */
  rel: string;
  /** 目录 mtime（毫秒；用于校验应用关闭期间的深层结构变化） */
  mtimeMs: number;
}

/** 快照参与哈希的遍历选项子集（剔除回调等不可序列化字段） */
export interface SnapshotWalkOptionsLike {
  /** 是否纳入点开头目录 */
  includeDotDirs: boolean;
  /** 忽略目录集 */
  ignoreDirs: readonly string[];
  /** 文件枚举上限 */
  maxFiles: number;
  /** 符号链接跟随策略 */
  followLinks: 'never' | 'roots' | 'always';
  /** 采集细节 */
  detail: 'minimal' | 'full';
  /** 目录内访问顺序 */
  order: 'unordered' | 'path';
  /** .gitignore 级联指纹 */
  gitignoreSignature?: string;
}

/** 遍历选项归一签名（忽略集排序、缺省指纹归一） */
export interface SnapshotOptionsSignature {
  /** 是否纳入点开头目录 */
  includeDotDirs: boolean;
  /** 排序去重后的忽略目录名 */
  ignoreDirs: string[];
  /** 文件枚举上限 */
  maxFiles: number;
  /** 符号链接跟随策略 */
  followLinks: 'never' | 'roots' | 'always';
  /** 采集细节 */
  detail: 'minimal' | 'full';
  /** 目录内访问顺序 */
  order: 'unordered' | 'path';
  /** .gitignore 级联指纹（缺省空串） */
  gitignoreSignature: string;
}

/** 持久化快照结构 */
export interface WorkspaceIndexSnapshot {
  /** 结构版本 */
  schemaVersion: number;
  /** 根路径哈希（不落明文绝对路径） */
  rootHash: string;
  /** 遍历选项哈希 */
  optionsHash: string;
  /** 保存时根目录 mtime（毫秒；校验目录级变更） */
  rootMtimeMs: number;
  /** 保存时间戳（毫秒） */
  savedAt: number;
  /** 是否因文件上限被截断 */
  truncated: boolean;
  /** 内容指纹（根/选项/逐条 rel+type+mtime+size+深层目录 mtime 派生） */
  fingerprint: string;
  /** 条目列表（仅相对路径） */
  entries: SnapshotEntry[];
  /** 深层目录 mtime 采样（旧快照无此字段；缺失时按 TTL 上限校验） */
  dirMtimes: SnapshotDirMtime[];
}

/** warm 校验结论 */
export type SnapshotWarmVerdict = 'warm' | 'stale' | 'mismatch';

/** 快照构建入参 */
export interface BuildSnapshotInput {
  /** 工作区根路径 */
  root: string;
  /** 遍历选项 */
  options: SnapshotWalkOptionsLike;
  /** 遍历条目 */
  entries: readonly CollectedEntry[];
  /** 根目录 mtime（毫秒） */
  rootMtimeMs: number;
  /** 是否因文件上限截断 */
  truncated: boolean;
  /** 深层目录 mtime 采样（可选；缺省表示本次无法采集） */
  dirMtimes?: readonly SnapshotDirMtime[];
  /** 当前时间（测试可注入） */
  now?: number;
}

/** warm 校验入参 */
export interface EvaluateWarmInput {
  /** 待校验快照 */
  snapshot: WorkspaceIndexSnapshot;
  /** 期望根哈希 */
  rootHash: string;
  /** 期望选项哈希 */
  optionsHash: string;
  /** 当前根目录 mtime（毫秒） */
  rootMtimeMs: number;
  /** 当前深层目录 mtime（缺省表示校验不可用，按 TTL 上限判定） */
  currentDirMtimes?: readonly SnapshotDirMtime[];
  /** 当前时间（毫秒） */
  now: number;
  /** 最大可接受年龄（毫秒；缺省用默认值） */
  maxAgeMs?: number;
}

/** 判定是否为 Windows 盘符路径（盘符 + 分隔符或盘符结尾；UNC/非 Windows 不命中） */
export function isWindowsDrivePath(target: string): boolean {
  return /^[A-Za-z]:($|[\\/])/.test(target);
}

/**
 * 规范化根路径（正斜杠 + 去尾斜杠）。
 * Windows 盘符路径整体折叠大小写，`C:\Foo` 与 `c:\foo` 归一后共享同一根哈希；
 * UNC 与非 Windows 路径保持原样，避免跨根误合并。
 */
export function normalizeSnapshotRoot(root: string): string {
  const normalized = root.replace(/\\/g, '/').replace(/\/+$/, '');
  return isWindowsDrivePath(normalized) ? normalized.toLowerCase() : normalized;
}

/**
 * 计算深层目录 mtime 自适应采样上限：按目录规模与最大深度放大，收敛到绝对区间。
 * 目录少时按实际规模取样，目录多/树更深时提高覆盖，超大仓仍受上限约束。
 * @param input 目录规模、最大深度（相对根路径段数）
 */
export function computeSnapshotDirMtimeSampleLimit(input: { dirCount: number; maxDepth: number }): number {
  if (!Number.isFinite(input.dirCount) || input.dirCount <= 0) {
    return 0;
  }
  const depth = Number.isFinite(input.maxDepth) ? Math.max(0, input.maxDepth - 1) : 0;
  const scaled = input.dirCount + depth * DIR_MTIME_DEPTH_BOOST;
  return Math.max(MIN_SNAPSHOT_DIR_MTIMES, Math.min(MAX_SNAPSHOT_DIR_MTIMES, Math.floor(scaled)));
}

/** 文本哈希（sha256 十六进制） */
function hashText(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** 计算根路径哈希（明文绝对路径不进入快照与文件名） */
export function computeSnapshotRootHash(root: string): string {
  return hashText(normalizeSnapshotRoot(root));
}

/** 归一遍历选项签名（忽略集排序，去空项） */
export function buildSnapshotOptionsSignature(options: SnapshotWalkOptionsLike): SnapshotOptionsSignature {
  return {
    includeDotDirs: options.includeDotDirs,
    ignoreDirs: options.ignoreDirs
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .sort(),
    maxFiles: options.maxFiles,
    followLinks: options.followLinks,
    detail: options.detail,
    order: options.order,
    gitignoreSignature: options.gitignoreSignature ?? '',
  };
}

/** 计算遍历选项哈希 */
export function computeSnapshotOptionsHash(signature: SnapshotOptionsSignature): string {
  return hashText(
    [
      String(signature.includeDotDirs),
      String(signature.maxFiles),
      signature.followLinks,
      signature.detail,
      signature.order,
      signature.ignoreDirs.join('\u0000'),
      signature.gitignoreSignature,
    ].join('\u0001'),
  );
}

/** 计算内容指纹（逐条覆盖 rel/type/mtime/size 与深层目录 mtime，防手工篡改与写坏） */
export function computeSnapshotFingerprint(input: {
  /** 根哈希 */
  rootHash: string;
  /** 选项哈希 */
  optionsHash: string;
  /** 条目列表 */
  entries: readonly SnapshotEntry[];
  /** 深层目录 mtime 采样（可选） */
  dirMtimes?: readonly SnapshotDirMtime[];
}): string {
  const hash = createHash('sha256');
  hash.update(input.rootHash);
  hash.update('\u0003');
  hash.update(input.optionsHash);
  for (const entry of input.entries) {
    hash.update('\u0001');
    hash.update(entry.rel);
    hash.update('\u0002');
    hash.update(entry.type);
    hash.update('\u0002');
    hash.update(String(entry.mtimeMs ?? 0));
    hash.update('\u0002');
    hash.update(String(entry.size ?? 0));
  }
  for (const dir of input.dirMtimes ?? []) {
    hash.update('\u0004');
    hash.update(dir.rel);
    hash.update('\u0002');
    hash.update(String(dir.mtimeMs));
  }
  return hash.digest('hex');
}

/** 遍历条目转快照条目（目录不带 mtime/size） */
function toSnapshotEntry(entry: CollectedEntry): SnapshotEntry {
  const record: SnapshotEntry = { rel: entry.rel, type: entry.type };
  if (entry.type === 'file') {
    if (entry.mtimeMs !== undefined) {
      record.mtimeMs = entry.mtimeMs;
    }
    if (entry.size !== undefined) {
      record.size = entry.size;
    }
  }
  return record;
}

/** 归一深层目录采样：仅保留安全相对路径，按路径排序并截断到上限 */
function normalizeDirMtimes(dirMtimes: readonly SnapshotDirMtime[] | undefined): SnapshotDirMtime[] {
  if (!dirMtimes || dirMtimes.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const out: SnapshotDirMtime[] = [];
  for (const dir of dirMtimes) {
    if (!isSafeRelativePath(dir.rel) || !Number.isFinite(dir.mtimeMs) || dir.mtimeMs < 0 || seen.has(dir.rel)) {
      continue;
    }
    seen.add(dir.rel);
    out.push({ rel: dir.rel, mtimeMs: dir.mtimeMs });
  }
  out.sort((left, right) => left.rel.localeCompare(right.rel));
  return out.slice(0, MAX_SNAPSHOT_DIR_MTIMES);
}

/** 构建快照（条目超上限时截断并标记 truncated） */
export function buildWorkspaceIndexSnapshot(input: BuildSnapshotInput): WorkspaceIndexSnapshot {
  const limited =
    input.entries.length > MAX_SNAPSHOT_ENTRIES ? input.entries.slice(0, MAX_SNAPSHOT_ENTRIES) : input.entries;
  const entries = limited.map(toSnapshotEntry);
  const dirMtimes = normalizeDirMtimes(input.dirMtimes);
  const rootHash = computeSnapshotRootHash(input.root);
  const optionsHash = computeSnapshotOptionsHash(buildSnapshotOptionsSignature(input.options));
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    rootHash,
    optionsHash,
    rootMtimeMs: input.rootMtimeMs,
    savedAt: input.now ?? Date.now(),
    truncated: input.truncated || limited.length !== input.entries.length,
    fingerprint: computeSnapshotFingerprint({ rootHash, optionsHash, entries, dirMtimes }),
    entries,
    dirMtimes,
  };
}

/** 序列化快照（紧凑数组形式，控制文件体积） */
export function serializeWorkspaceIndexSnapshot(snapshot: WorkspaceIndexSnapshot): string {
  return JSON.stringify({
    v: snapshot.schemaVersion,
    rh: snapshot.rootHash,
    oh: snapshot.optionsHash,
    rm: snapshot.rootMtimeMs,
    at: snapshot.savedAt,
    tr: snapshot.truncated,
    fp: snapshot.fingerprint,
    e: snapshot.entries.map((entry) => [
      entry.rel,
      entry.type === 'file' ? 0 : 1,
      entry.mtimeMs ?? 0,
      entry.size ?? 0,
    ]),
    dm: snapshot.dirMtimes.map((dir) => [dir.rel, dir.mtimeMs]),
  });
}

/** 读取 unknown 为普通对象 */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 校验哈希字段（十六进制定长范围） */
function asHash(value: unknown): string | null {
  if (typeof value !== 'string' || !/^[a-f0-9]{16,128}$/i.test(value)) {
    return null;
  }
  return value.toLowerCase();
}

/** 校验非负有限数字 */
function asNonNegativeNumber(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

/** 判定安全相对路径（拒绝绝对路径、盘符、回退段与空段） */
function isSafeRelativePath(rel: string): boolean {
  if (rel.length === 0 || rel.length > 4096) {
    return false;
  }
  if (rel.startsWith('/') || rel.includes('\\') || rel.includes('\u0000')) {
    return false;
  }
  if (/^[A-Za-z]:/.test(rel)) {
    return false;
  }
  return rel.split('/').every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

/** 解析单条快照条目（任何非法字段返回 null） */
function parseSnapshotEntry(raw: unknown): SnapshotEntry | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 4) {
    return null;
  }
  const rel = raw[0];
  if (typeof rel !== 'string' || !isSafeRelativePath(rel)) {
    return null;
  }
  const typeCode = raw[1];
  if (typeCode !== 0 && typeCode !== 1) {
    return null;
  }
  const mtimeMs = raw.length > 2 ? asNonNegativeNumber(raw[2]) : 0;
  const size = raw.length > 3 ? asNonNegativeNumber(raw[3]) : 0;
  if (mtimeMs === null || size === null) {
    return null;
  }
  const entry: SnapshotEntry = { rel, type: typeCode === 0 ? 'file' : 'dir' };
  if (mtimeMs > 0) {
    entry.mtimeMs = mtimeMs;
  }
  if (size > 0) {
    entry.size = size;
  }
  return entry;
}

/** 解析深层目录 mtime 采样（缺省为空；任何非法项返回 null） */
function parseSnapshotDirMtimes(raw: unknown): SnapshotDirMtime[] | null {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw) || raw.length > MAX_SNAPSHOT_DIR_MTIMES) {
    return null;
  }
  const out: SnapshotDirMtime[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!Array.isArray(item) || item.length !== 2) {
      return null;
    }
    const rel = item[0];
    const mtimeMs = asNonNegativeNumber(item[1]);
    if (typeof rel !== 'string' || !isSafeRelativePath(rel) || mtimeMs === null || seen.has(rel)) {
      return null;
    }
    seen.add(rel);
    out.push({ rel, mtimeMs });
  }
  return out;
}

/** 解析持久化快照（损坏/版本不符/指纹不符返回 null） */
export function parseWorkspaceIndexSnapshot(raw: string): WorkspaceIndexSnapshot | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_SNAPSHOT_BYTES) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const record = asRecord(parsed);
  if (!record || record.v !== SNAPSHOT_SCHEMA_VERSION) {
    return null;
  }
  const rootHash = asHash(record.rh);
  const optionsHash = asHash(record.oh);
  const rootMtimeMs = asNonNegativeNumber(record.rm);
  const savedAt = asNonNegativeNumber(record.at);
  const fingerprint = asHash(record.fp);
  if (!rootHash || !optionsHash || rootMtimeMs === null || savedAt === null || !fingerprint) {
    return null;
  }
  const rawEntries = record.e;
  if (typeof record.tr !== 'boolean' || !Array.isArray(rawEntries) || rawEntries.length > MAX_SNAPSHOT_ENTRIES) {
    return null;
  }
  const entries: SnapshotEntry[] = [];
  const seen = new Set<string>();
  for (const rawEntry of rawEntries) {
    const entry = parseSnapshotEntry(rawEntry);
    if (!entry || seen.has(entry.rel)) {
      return null;
    }
    seen.add(entry.rel);
    entries.push(entry);
  }
  const dirMtimes = parseSnapshotDirMtimes(record.dm);
  if (!dirMtimes) {
    return null;
  }
  const computed = computeSnapshotFingerprint({ rootHash, optionsHash, entries, dirMtimes });
  if (computed !== fingerprint) {
    return null;
  }
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    rootHash,
    optionsHash,
    rootMtimeMs,
    savedAt,
    truncated: record.tr,
    fingerprint,
    entries,
    dirMtimes,
  };
}

/**
 * 判断深层目录 mtime 是否与快照一致（目录缺失或时间不符视为结构变化）。
 * 只校验快照记录过的目录：当前采样多出的目录不单独判错，避免采样集合差异误判合法快照。
 */
function matchesDeepDirMtimes(
  recorded: readonly SnapshotDirMtime[],
  current: readonly SnapshotDirMtime[] | undefined,
): boolean | null {
  if (recorded.length === 0 || !current) {
    return null;
  }
  const byRel = new Map(current.map((dir) => [dir.rel, dir.mtimeMs]));
  for (const dir of recorded) {
    const mtime = byRel.get(dir.rel);
    if (mtime === undefined || Math.round(mtime) !== Math.round(dir.mtimeMs)) {
      return false;
    }
  }
  return true;
}

/** 判断快照能否 warm 加载（不匹配/超龄分别返回原因，调用方清理后重建） */
export function evaluateSnapshotForWarm(input: EvaluateWarmInput): SnapshotWarmVerdict {
  if (input.snapshot.rootHash !== input.rootHash) {
    return 'mismatch';
  }
  if (input.snapshot.optionsHash !== input.optionsHash) {
    return 'mismatch';
  }
  if (Math.round(input.snapshot.rootMtimeMs) !== Math.round(input.rootMtimeMs)) {
    return 'mismatch';
  }
  if (input.snapshot.savedAt - input.now > FUTURE_TOLERANCE_MS) {
    return 'mismatch';
  }
  const deepVerdict = matchesDeepDirMtimes(input.snapshot.dirMtimes, input.currentDirMtimes);
  if (deepVerdict === false) {
    return 'mismatch';
  }
  // info 深层目录校验可用时沿用默认年龄；不可用（旧快照/未提供当前值）时收紧到 TTL 上限
  const deepAvailable = deepVerdict === true;
  const maxAgeMs =
    input.maxAgeMs ??
    (deepAvailable ? DEFAULT_SNAPSHOT_WARM_MAX_AGE_MS : DEFAULT_SNAPSHOT_DEEP_UNAVAILABLE_MAX_AGE_MS);
  if (input.now - input.snapshot.savedAt > maxAgeMs) {
    return 'stale';
  }
  return 'warm';
}
