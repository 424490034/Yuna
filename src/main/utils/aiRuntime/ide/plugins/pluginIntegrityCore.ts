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
        if (entry.name === '.git') {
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

/** 归一化摘要声明（支持 sha256: 前缀与裸十六进制；非法返回 null） */
export function parsePluginIntegritySpec(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim().toLowerCase();
  const value = trimmed.startsWith('sha256:') ? trimmed.slice('sha256:'.length) : trimmed;
  return /^[a-f0-9]{64}$/.test(value) ? value : null;
}

/** 校验已安装插件是否仍匹配锁定摘要（无锁定时通过） */
export function verifyInstalledPluginIntegrity(pluginDir: string, lockedDigest: string | undefined): boolean {
  const expected = parsePluginIntegritySpec(lockedDigest);
  if (!expected) {
    return true;
  }
  try {
    return computePluginDigestSync(pluginDir).toLowerCase() === expected;
  } catch {
    return false;
  }
}
