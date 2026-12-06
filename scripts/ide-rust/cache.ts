import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { computeFingerprint, type FingerprintFile } from './fingerprint';

/** 构建缓存清单结构。 */
export interface CacheManifest {
  fingerprint: string;
  profile: string;
  version: string;
  addonSize: number;
  addonSha256: string;
  createdAt: string;
}

/** 缓存校验的期望值。 */
export interface CacheExpectation {
  fingerprint: string;
  profile: string;
  version: string;
}

/** addon 产物当前状态。 */
export interface CacheArtifact {
  exists: boolean;
  size?: number;
  sha256?: string;
}

/** 缓存复用决策。 */
export type CacheDecision = { reuse: true } | { reuse: false; reason: string };

/** 指纹采集入参。 */
export interface BuildFingerprintInput {
  root: string;
  platform: string;
  arch: string;
  profile: string;
  version: string;
}

/** 缓存位置入参。 */
export interface CacheLocation {
  root: string;
  platform: string;
  arch: string;
  profile: string;
}

/** 指纹采集时跳过的目录名。 */
const EXCLUDED_DIRS = new Set(['target', 'dist', '.cache', '.tools', 'node_modules', '.git']);

/** 判断是否为非空字符串。 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** 校验清单结构是否完整。 */
export function isCacheManifest(value: unknown): value is CacheManifest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    isNonEmptyString(record.fingerprint) &&
    isNonEmptyString(record.profile) &&
    isNonEmptyString(record.version) &&
    typeof record.addonSize === 'number' &&
    Number.isFinite(record.addonSize) &&
    record.addonSize >= 0 &&
    isNonEmptyString(record.addonSha256) &&
    isNonEmptyString(record.createdAt)
  );
}

/** 校验清单是否与当前构建期望匹配。 */
export function isManifestValid(value: unknown, expected: CacheExpectation): value is CacheManifest {
  if (!isCacheManifest(value)) return false;
  return (
    value.fingerprint === expected.fingerprint &&
    value.profile === expected.profile &&
    value.version === expected.version
  );
}

/** 纯函数：决定是否复用缓存产物。 */
export function decideCacheReuse(input: {
  manifest: unknown;
  expected: CacheExpectation;
  artifact: CacheArtifact;
}): CacheDecision {
  // 清单缺失或指纹/档位/版本不匹配时不能复用
  if (!isManifestValid(input.manifest, input.expected)) {
    return { reuse: false, reason: '缓存清单缺失或与当前输入不匹配' };
  }
  const manifest = input.manifest;
  // addon 缺失时不能复用
  if (!input.artifact.exists) {
    return { reuse: false, reason: '缓存 addon 不存在' };
  }
  // 大小不符时不能复用
  if (input.artifact.size !== manifest.addonSize) {
    return { reuse: false, reason: 'addon 大小与清单不一致' };
  }
  // 哈希不符时不能复用
  if (input.artifact.sha256 !== manifest.addonSha256) {
    return { reuse: false, reason: 'addon 哈希与清单不一致' };
  }
  return { reuse: true };
}

/** 纯函数：综合 --force 与缓存状态决定是否复用。 */
export function decideBuildReuse(input: {
  force: boolean;
  manifest: unknown;
  expected: CacheExpectation;
  artifact: CacheArtifact;
}): CacheDecision {
  // --force 始终重建
  if (input.force) return { reuse: false, reason: '--force 强制重建' };
  return decideCacheReuse(input);
}

/** 计算文件的 sha256。 */
export function sha256File(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

/** 读取 addon 当前的大小与哈希。 */
export function readArtifactState(addonPath: string): CacheArtifact {
  if (!existsSync(addonPath)) return { exists: false };
  const stat = statSync(addonPath);
  return { exists: true, size: stat.size, sha256: sha256File(addonPath) };
}

/** 递归收集目录下的文件内容。 */
function collectDirectory(dir: string, root: string, files: FingerprintFile[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    // 跳过构建产物与依赖目录
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      collectDirectory(path.join(dir, entry.name), root, files);
      continue;
    }
    // 仅收集普通文件，忽略软链接等特殊项
    if (!entry.isFile()) continue;
    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(root, fullPath).split(path.sep).join('/');
    files.push({ path: relativePath, content: readFileSync(fullPath) });
  }
}

/** 收集 rust/ide 与根构建脚本的指纹输入。 */
export function collectFingerprintFiles(root: string): FingerprintFile[] {
  const files: FingerprintFile[] = [];
  collectDirectory(path.join(root, 'rust', 'ide'), root, files);
  const scriptsDir = path.join(root, 'scripts', 'ide-rust');
  if (existsSync(scriptsDir)) {
    for (const name of readdirSync(scriptsDir)) {
      // 仅纳入构建逻辑的 TypeScript 源文件
      if (!name.endsWith('.ts')) continue;
      const fullPath = path.join(scriptsDir, name);
      files.push({ path: `scripts/ide-rust/${name}`, content: readFileSync(fullPath) });
    }
  }
  return files;
}

/** 计算构建指纹，纳入平台、架构、档位与 natives 版本。 */
export function computeBuildFingerprint(input: BuildFingerprintInput): string {
  const files = collectFingerprintFiles(input.root);
  // 用合成文件把版本纳入指纹，防止包版本变化后误复用
  files.push({ path: '__natives_version__', content: input.version });
  return computeFingerprint({
    platform: input.platform,
    arch: input.arch,
    profile: input.profile,
    files,
  });
}

/** 计算缓存清单路径：rust/ide/.cache/<platform>-<arch>/<profile>.json。 */
export function resolveCacheManifestPath(input: CacheLocation): string {
  return path.join(input.root, 'rust', 'ide', '.cache', `${input.platform}-${input.arch}`, `${input.profile}.json`);
}

/** 读取缓存清单，缺失或损坏时返回 null。 */
export function readCacheManifest(manifestPath: string): unknown {
  if (!existsSync(manifestPath)) return null;
  try {
    return JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    return null;
  }
}

/** 原子写入缓存清单。 */
export function writeCacheManifest(manifestPath: string, manifest: CacheManifest): void {
  mkdirSync(path.dirname(manifestPath), { recursive: true });
  const tempPath = `${manifestPath}.tmp.${process.pid}`;
  writeFileSync(tempPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  renameSync(tempPath, manifestPath);
}

/** 计算 vendor 内 addon 的路径。 */
export function resolveVendorAddonPath(root: string, platform: string, arch: string): string {
  return path.join(
    root,
    'build',
    'ide',
    'vendor',
    '@yuna-platform',
    'ide-natives',
    'native',
    `yuna_natives.${platform}-${arch}.node`,
  );
}
