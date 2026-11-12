/**
 * skillPackagePublish — 技能发布打包与发布前密钥扫描
 *
 * 口径：
 * - 输入单技能目录，输出 zip/tar.gz 产物（归档根即技能根，可被既有导入流程消费）；
 * - 打包前校验清单并扫描密钥，任一失败即拒绝出包；
 * - 文本扫描复用凭据形态检测规则，二进制文件跳过内容扫描。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { create as createTar } from 'tar';
import {
  isPackableRelativePath,
  scanPackageSecrets,
  validatePublishManifest,
  type PackageFileEntry,
  type PackageSecretHit,
  type PackageTextFile,
} from './skillPackagePublishCore';
import type { SkillManifest } from './skillPackageCore';

/** 发布格式 */
export type SkillPackageFormat = 'zip' | 'tar';

/** 打包结果 */
export interface PublishSkillPackageResult {
  /** 是否成功 */
  ok: boolean;
  /** 产物绝对路径 */
  artifactPath?: string;
  /** 发布格式 */
  format: SkillPackageFormat;
  /** 校验后的清单 */
  manifest?: SkillManifest;
  /** 密钥命中（命中时不出包） */
  secrets: PackageSecretHit[];
  /** 错误列表 */
  errors: string[];
}

/** 视为文本的扩展名（其余按二进制跳过扫描） */
const TEXT_EXTENSIONS = new Set([
  '.md', '.txt', '.json', '.yaml', '.yml', '.toml', '.js', '.ts', '.tsx', '.jsx',
  '.sh', '.ps1', '.py', '.ini', '.conf', '.csv', '.html', '.css',
]);

/** 递归收集技能目录内可打包文件 */
async function collectPackageFiles(skillDir: string): Promise<PackageFileEntry[]> {
  const out: PackageFileEntry[] = [];
  const walk = async (dirAbs: string, relPrefix: string): Promise<void> => {
    const entries = await fs.readdir(dirAbs, { withFileTypes: true });
    for (const entry of entries) {
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (!isPackableRelativePath(rel)) {
        continue;
      }
      const abs = path.join(dirAbs, entry.name);
      if (entry.isDirectory()) {
        await walk(abs, rel);
      } else if (entry.isFile()) {
        out.push({ path: rel, absPath: abs });
      }
    }
  };
  await walk(skillDir, '');
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** 读取可扫描文本文件（二进制跳过） */
async function readTextFiles(files: readonly PackageFileEntry[]): Promise<PackageTextFile[]> {
  const out: PackageTextFile[] = [];
  for (const file of files) {
    const ext = path.extname(file.path).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext)) {
      continue;
    }
    const content = await fs.readFile(file.absPath, 'utf8').catch(() => null);
    if (content !== null) {
      out.push({ path: file.path, content });
    }
  }
  return out;
}

/** 生成 zip 归档（归档根即技能根） */
async function writeZipArchive(params: {
  skillDir: string;
  files: readonly PackageFileEntry[];
  artifactPath: string;
}): Promise<void> {
  const zip = new JSZip();
  for (const file of params.files) {
    zip.file(file.path, await fs.readFile(file.absPath));
  }
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  await fs.writeFile(params.artifactPath, buffer);
}

/** 生成 tar.gz 归档（归档根即技能根） */
async function writeTarArchive(params: {
  skillDir: string;
  files: readonly PackageFileEntry[];
  artifactPath: string;
}): Promise<void> {
  await createTar(
    { gzip: true, file: params.artifactPath, cwd: params.skillDir },
    params.files.map((file) => file.path),
  );
}

/** 发布技能包（清单校验 + 密钥扫描 + 归档） */
export async function publishSkillPackage(params: {
  skillDir: string;
  artifactPath: string;
  format: SkillPackageFormat;
}): Promise<PublishSkillPackageResult> {
  const format = params.format;
  const errors: string[] = [];
  const skillDir = path.resolve(params.skillDir);
  let files: PackageFileEntry[];
  try {
    files = await collectPackageFiles(skillDir);
  } catch (error) {
    return {
      ok: false,
      format,
      secrets: [],
      errors: [`读取技能目录失败：${error instanceof Error ? error.message : String(error)}`],
    };
  }
  if (files.length === 0) {
    return { ok: false, format, secrets: [], errors: ['技能目录为空'] };
  }
  const skillMd = files.find((file) => file.path.toUpperCase() === 'SKILL.MD');
  if (!skillMd) {
    return { ok: false, format, secrets: [], errors: ['缺少 SKILL.md'] };
  }
  const skillContent = await fs.readFile(skillMd.absPath, 'utf8').catch(() => '');
  const explicitManifest = files.find((file) => file.path.toLowerCase() === 'manifest.json');
  let explicit: unknown;
  if (explicitManifest) {
    const raw = await fs.readFile(explicitManifest.absPath, 'utf8').catch(() => '');
    try {
      explicit = JSON.parse(raw) as unknown;
    } catch {
      errors.push('manifest.json 不是合法 JSON');
    }
  }
  const validation = validatePublishManifest({ explicitManifest: explicit, skillContent });
  if (!validation.ok || !validation.manifest) {
    return {
      ok: false,
      format,
      secrets: [],
      errors: [...errors, ...validation.errors],
    };
  }
  const textFiles = await readTextFiles(files);
  const scan = scanPackageSecrets(textFiles);
  if (scan.found) {
    return {
      ok: false,
      format,
      manifest: validation.manifest,
      secrets: scan.hits,
      errors: ['发布前密钥扫描命中，已拒绝打包'],
    };
  }
  await fs.mkdir(path.dirname(params.artifactPath), { recursive: true });
  try {
    if (format === 'zip') {
      await writeZipArchive({ skillDir, files, artifactPath: params.artifactPath });
    } else {
      await writeTarArchive({ skillDir, files, artifactPath: params.artifactPath });
    }
  } catch (error) {
    return {
      ok: false,
      format,
      manifest: validation.manifest,
      secrets: [],
      errors: [`归档写入失败：${error instanceof Error ? error.message : String(error)}`],
    };
  }
  return {
    ok: true,
    format,
    artifactPath: path.resolve(params.artifactPath),
    manifest: validation.manifest,
    secrets: [],
    errors: [...errors, ...validation.warnings],
  };
}
