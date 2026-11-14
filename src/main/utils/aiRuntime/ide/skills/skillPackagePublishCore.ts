/**
 * skillPackagePublishCore — 技能发布打包纯逻辑
 *
 * 口径：
 * - 发布前复用凭据形态检测规则扫描包内文本，命中即拒绝发布；
 * - 清单从 SKILL.md frontmatter 推导并校验，非法清单不出包；
 * - 产物结构为「单个技能目录 + SKILL.md」，可被既有 zip 导入流程消费。
 */

import { findCredentials } from '../../core/credentialPatternsCore';
import { validateSkillManifest, type SkillManifestValidation } from './skillPackageCore';

/** 待扫描的包内文件 */
export interface PackageTextFile {
  /** 包内相对路径（POSIX） */
  path: string;
  /** 文本内容 */
  content: string;
}

/** 密钥命中（不携带明文） */
export interface PackageSecretHit {
  /** 包内相对路径 */
  path: string;
  /** 凭据形态名 */
  name: string;
  /** 行号（1 起） */
  line: number;
  /** 明文首尾掩码 */
  masked: string;
}

/** 单文件密钥扫描结论 */
export interface SecretScanResult {
  /** 命中列表 */
  hits: PackageSecretHit[];
  /** 是否发现密钥 */
  found: boolean;
}

/** 生成明文掩码（保留前 4 位，其余隐藏） */
function maskValue(value: string): string {
  if (value.length <= 4) {
    return '****';
  }
  return `${value.slice(0, 4)}${'*'.repeat(Math.min(8, value.length - 4))}`;
}

/** 计算命中所在行号 */
function lineOf(text: string, index: number): number {
  let line = 1;
  for (let cursor = 0; cursor < index && cursor < text.length; cursor += 1) {
    if (text[cursor] === '\n') {
      line += 1;
    }
  }
  return line;
}

/** 扫描包内文本文件的凭据形态 */
export function scanPackageSecrets(files: readonly PackageTextFile[]): SecretScanResult {
  const hits: PackageSecretHit[] = [];
  for (const file of files) {
    const found = findCredentials(file.content);
    for (const hit of found) {
      hits.push({
        path: file.path,
        name: hit.name,
        line: lineOf(file.content, hit.start),
        masked: maskValue(hit.value),
      });
    }
  }
  return { hits, found: hits.length > 0 };
}

/** 解析 SKILL.md frontmatter 为清单对象（缺失字段返回空对象） */
export function parseSkillFrontmatterManifest(raw: string): Record<string, unknown> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw.trimStart());
  if (!match) {
    return {};
  }
  const out: Record<string, unknown> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const item = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!item) {
      continue;
    }
    const value = item[2].replace(/^["']|["']$/g, '').trim();
    out[item[1]] = value;
  }
  const files = out.files;
  if (typeof files === 'string' && files) {
    out.files = files.split(',').map((part) => part.trim()).filter(Boolean);
  }
  return out;
}

/** 校验发布用清单（显式 manifest.json 优先，其次 SKILL.md frontmatter） */
export function validatePublishManifest(params: {
  explicitManifest?: unknown;
  skillContent?: string;
}): SkillManifestValidation {
  const raw =
    params.explicitManifest ??
    (params.skillContent ? parseSkillFrontmatterManifest(params.skillContent) : undefined);
  if (!raw) {
    return { ok: false, errors: ['缺少 SKILL.md 或 manifest.json'], warnings: [] };
  }
  return validateSkillManifest(raw);
}

/** 包内文件条目（用于归档） */
export interface PackageFileEntry {
  /** 包内相对路径（POSIX） */
  path: string;
  /** 绝对路径 */
  absPath: string;
}

/** 过滤可打包文件（跳过依赖与版本库目录） */
export function isPackableRelativePath(relative: string): boolean {
  const segments = relative.replace(/\\/g, '/').split('/');
  if (segments.some((segment) => segment === 'node_modules' || segment === '.git')) {
    return false;
  }
  return !relative.endsWith('.tmp');
}
