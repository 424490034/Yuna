/**
 * pluginIntegrityCore — 插件包摘要与哈希锁定（纯逻辑）
 *
 * 口径：
 * - 摘要覆盖插件目录全部文件，排除签名文件、安装元数据与 .git；
 * - 摘要声明支持 sha256: 前缀与裸十六进制；
 * - 安装完成后摘要写入元数据，后续读取按摘要锁定校验篡改。
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getSharedPluginState } from './sharedPluginState';

/** 签名状态（安装元数据回显） */
export type PluginSignatureStatus = 'verified' | 'missing' | 'invalid' | 'untrusted' | 'error';

/** 可信公钥 */
export interface PluginTrustedKey {
  /** 密钥标识 */
  keyId: string;
  /** Ed25519 公钥（PEM） */
  publicKey: string;
}

/** 摘要排除的相对路径（安装元数据与签名自身不参与摘要） */
const DIGEST_EXCLUDED_FILES: ReadonlySet<string> = new Set(['plugin.sig', '.yuna-plugin.json']);

/** 递归列出参与摘要的文件（相对路径，POSIX 分隔） */
function listDigestFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (current: string, relative: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const childRelative = relative ? `${relative}/${entry.name}` : entry.name;
      const childPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        // info .git 与安装期生成的 node_modules 不参与摘要
        if (entry.name === '.git' || entry.name === 'node_modules') {
          continue;
        }
        walk(childPath, childRelative);
        continue;
      }
      if (!entry.isFile() || DIGEST_EXCLUDED_FILES.has(childRelative)) {
        continue;
      }
      out.push(childRelative);
    }
  };
  walk(root, '');
  return out.sort();
}

/**
 * 计算插件目录摘要（路径 + 文件内容 SHA-256）。
 * @param root 插件目录
 * @returns 十六进制摘要
 */
export function computePluginDigestSync(root: string): string {
  const hash = createHash('sha256');
  for (const relative of listDigestFiles(root)) {
    hash.update(relative);
    hash.update('\0');
    hash.update(createHash('sha256').update(fs.readFileSync(path.join(root, relative))).digest());
  }
  return hash.digest('hex');
}

/** 指纹缓存上限（按插件目录数量设定，超出淘汰最久未用条目） */
const MAX_FINGERPRINT_CACHE = 512;

/** 完整性校验缓存条目（指纹不变时复用内容摘要结论，避免每轮全量读文件） */
interface IntegrityCacheEntry {
  /** 目录指纹（mtime + size） */
  fingerprint: string;
  /** 锁定摘要（声明值） */
  lockedDigest: string;
  /** 校验结论 */
  valid: boolean;
  /** 最后访问序号 */
  lastAccess: number;
}

/** 完整性校验缓存与统计（跨 chunk 共享单例） */
const integrityState = getSharedPluginState('pluginIntegrityCore.state', () => ({
  /** 完整性校验缓存表（键为规范化插件目录） */
  integrityCache: new Map<string, IntegrityCacheEntry>(),
  /** 完整性缓存访问序号 */
  integrityAccessCounter: 0,
  /** 完整性缓存统计（供诊断与测试） */
  integrityCacheStats: { misses: 0, hits: 0 },
}));
const integrityCache = integrityState.integrityCache;
const integrityCacheStats = integrityState.integrityCacheStats;

/** 读取完整性缓存统计（只读快照） */
export function getPluginIntegrityCacheStats(): { misses: number; hits: number } {
  return { ...integrityCacheStats };
}

/** 复位完整性缓存与统计（测试专用） */
export function resetPluginIntegrityCacheForTest(): void {
  integrityCache.clear();
  integrityCacheStats.misses = 0;
  integrityCacheStats.hits = 0;
  integrityState.integrityAccessCounter = 0;
}

/** 规范化缓存键（Windows 大小写不敏感） */
function integrityCacheKey(root: string): string {
  const resolved = path.resolve(root);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 计算插件目录指纹（相对路径 + mtime + size，不读取文件内容）。
 *
 * 指纹只用于判断「目录自上次摘要校验后是否变化」：变化的目录重新做内容摘要，
 * 未变化的目录直接复用上次结论；内容摘要仍是完整性与签名校验的权威值。
 * @param root 插件目录
 * @returns 十六进制指纹
 */
export function computePluginFingerprintSync(root: string): string {
  const hash = createHash('sha256');
  const files = listDigestFiles(root);
  for (const relative of files) {
    const stat = fs.statSync(path.join(root, relative));
    hash.update(relative);
    hash.update('\0');
    hash.update(`${stat.mtimeMs}`);
    hash.update('\0');
    hash.update(`${stat.size}`);
    hash.update('\n');
  }
  return hash.digest('hex');
}

/** 归一化摘要声明（支持 sha256: 前缀与裸十六进制；非法返回 null） */
export function parsePluginIntegritySpec(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim().toLowerCase();
  const value = trimmed.startsWith('sha256:') ? trimmed.slice('sha256:'.length) : trimmed;
  return /^[a-f0-9]{64}$/.test(value) ? value : null;
}

/**
 * 校验已安装插件是否仍匹配锁定摘要（无锁定时通过）。
 *
 * 先算轻量指纹：指纹与锁定摘要都未变化时直接复用上次结论；
 * 指纹变化才重新做全目录内容摘要（内容摘要是权威判定，保持失效正确性）。
 */
export function verifyInstalledPluginIntegrity(pluginDir: string, lockedDigest: string | undefined): boolean {
  const expected = parsePluginIntegritySpec(lockedDigest);
  if (!expected) {
    return true;
  }
  let fingerprint: string;
  try {
    fingerprint = computePluginFingerprintSync(pluginDir);
  } catch {
    return false;
  }
  const key = integrityCacheKey(pluginDir);
  const cached = integrityCache.get(key);
  if (cached && cached.fingerprint === fingerprint && cached.lockedDigest === expected) {
    integrityState.integrityAccessCounter += 1;
    cached.lastAccess = integrityState.integrityAccessCounter;
    integrityCacheStats.hits += 1;
    return cached.valid;
  }
  integrityCacheStats.misses += 1;
  let valid = false;
  try {
    valid = computePluginDigestSync(pluginDir).toLowerCase() === expected;
  } catch {
    valid = false;
  }
  integrityState.integrityAccessCounter += 1;
  integrityCache.set(key, { fingerprint, lockedDigest: expected, valid, lastAccess: integrityState.integrityAccessCounter });
  // info 有界缓存：超过上限淘汰最久未使用条目
  while (integrityCache.size > MAX_FINGERPRINT_CACHE) {
    let oldestKey: string | null = null;
    let oldestAccess = Number.POSITIVE_INFINITY;
    for (const [candidateKey, entry] of integrityCache) {
      if (entry.lastAccess < oldestAccess) {
        oldestAccess = entry.lastAccess;
        oldestKey = candidateKey;
      }
    }
    if (!oldestKey) {
      break;
    }
    integrityCache.delete(oldestKey);
  }
  return valid;
}
