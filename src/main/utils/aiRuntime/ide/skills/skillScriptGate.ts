/**
 * skillScriptGate — 技能包脚本门禁 IO 层
 *
 * 口径：
 * - 解包/安装前扫描目录或 zip：识别脚本、可执行文件、安装钩子与不安全路径；
 * - zip 先按字节做完整性校验（SRI），再按条目名校验目录穿越；
 * - 目录扫描拒绝逃出根目录的符号链接，且不跟随已访问目录防止环路。
 */

import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import JSZip from 'jszip';
import { verifySkillIntegrity } from '../../skills/skillIntegrityCore';
import {
  evaluateSkillPackageGate,
  getArtifactExtension,
  isSafePackageEntryPath,
  type SkillGateFile,
  type SkillScriptFinding,
} from './skillScriptGateCore';

/** 门禁扫描结论 */
export interface SkillPackageScanResult {
  /** 是否安全和可继续（存在不安全路径时为 false） */
  ok: boolean;
  /** 脚本/命令/安装钩子命中 */
  findings: SkillScriptFinding[];
  /** 不安全路径（绝对路径、目录穿越、逃逸符号链接） */
  unsafePaths: string[];
  /** 读取失败原因 */
  error?: string;
}

/** zip 条目内部尺寸视图（仅读取用于限制文件头采样，避免解压超大条目） */
interface ZipEntrySizeView {
  /** 条目压缩数据描述 */
  _data?: {
    /** 解压后大小 */
    uncompressedSize?: number;
  };
}

/** 完整性校验结论 */
export interface SkillPackageIntegrityResult {
  /** 校验状态（未提供预期值时 skipped） */
  status: 'skipped' | 'ok' | 'mismatch' | 'invalid';
  /** 预期 SRI */
  expected?: string;
  /** 实际 SRI */
  actual?: string;
}

/** 目录扫描聚合器 */
interface DirectoryScanSink {
  /** 文件条目 */
  files: SkillGateFile[];
  /** package.json 解析结果 */
  packageJson: unknown[];
  /** SKILL.md 原文 */
  skillMds: string[];
  /** manifest.json 解析结果 */
  manifestJson: unknown[];
  /** 不安全路径 */
  unsafePaths: string[];
}

/** 读取文件头字节（用于 shebang / magic 识别） */
async function readHead(absPath: string): Promise<string | undefined> {
  try {
    const handle = await fsp.open(absPath, 'r');
    try {
      const buffer = Buffer.alloc(16);
      const { bytesRead } = await handle.read(buffer, 0, 16, 0);
      return bytesRead > 0 ? buffer.subarray(0, bytesRead).toString('latin1') : undefined;
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

/** 安全解析 JSON（失败返回 null） */
function parseJsonSafe(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 判断真实路径是否位于根目录内 */
function isInsideRoot(rootReal: string, targetReal: string): boolean {
  const relative = path.relative(rootReal, targetReal);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** 收集单个文件到扫描聚合器 */
async function collectFile(
  absPath: string,
  relPath: string,
  sink: DirectoryScanSink,
): Promise<void> {
  sink.files.push({ path: relPath, head: await readHead(absPath) });
  const base = relPath.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';
  if (base === 'package.json' || base === 'manifest.json' || base === 'skill.md') {
    const raw = await fsp.readFile(absPath, 'utf8').catch(() => null);
    if (raw === null) {
      return;
    }
    if (base === 'skill.md') {
      sink.skillMds.push(raw);
      return;
    }
    const parsed = parseJsonSafe(raw);
    if (parsed !== null) {
      if (base === 'package.json') {
        sink.packageJson.push(parsed);
      } else {
        sink.manifestJson.push(parsed);
      }
    }
  }
}

/** 递归扫描目录（拒绝逃逸符号链接与路径环路） */
async function walkDirectory(params: {
  rootReal: string;
  dirAbs: string;
  relPrefix: string;
  sink: DirectoryScanSink;
  visitedDirs: Set<string>;
}): Promise<void> {
  const { rootReal, dirAbs, relPrefix, sink, visitedDirs } = params;
  const entries = await fsp.readdir(dirAbs, { withFileTypes: true });
  for (const entry of entries) {
    const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    const absPath = path.join(dirAbs, entry.name);
    if (!isSafePackageEntryPath(relPath)) {
      sink.unsafePaths.push(relPath);
      continue;
    }
    if (entry.isSymbolicLink()) {
      const targetReal = await fsp.realpath(absPath).catch(() => null);
      if (!targetReal || !isInsideRoot(rootReal, targetReal)) {
        sink.unsafePaths.push(relPath);
        continue;
      }
      const targetStat = await fsp.stat(absPath).catch(() => null);
      if (targetStat?.isDirectory()) {
        if (!visitedDirs.has(targetReal)) {
          visitedDirs.add(targetReal);
          await walkDirectory({ rootReal, dirAbs: absPath, relPrefix: relPath, sink, visitedDirs });
        }
      } else if (targetStat?.isFile()) {
        await collectFile(absPath, relPath, sink);
      }
      continue;
    }
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') {
        continue;
      }
      await walkDirectory({ rootReal, dirAbs: absPath, relPrefix: relPath, sink, visitedDirs });
      continue;
    }
    if (entry.isFile()) {
      await collectFile(absPath, relPath, sink);
    }
  }
}

/** 扫描目录技能包（脚本/命令/安装钩子 + 路径安全） */
export async function scanDirectoryArtifacts(root: string): Promise<SkillPackageScanResult> {
  try {
    const rootReal = await fsp.realpath(root);
    const sink: DirectoryScanSink = {
      files: [],
      packageJson: [],
      skillMds: [],
      manifestJson: [],
      unsafePaths: [],
    };
    await walkDirectory({
      rootReal,
      dirAbs: rootReal,
      relPrefix: '',
      sink,
      visitedDirs: new Set([rootReal]),
    });
    const gate = evaluateSkillPackageGate({
      files: sink.files,
      packageJson: sink.packageJson,
      skillMds: sink.skillMds,
      manifestJson: sink.manifestJson,
    });
    return {
      ok: sink.unsafePaths.length === 0,
      findings: gate.findings,
      unsafePaths: sink.unsafePaths,
    };
  } catch (error) {
    return {
      ok: false,
      findings: [],
      unsafePaths: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 扫描 zip 技能包（解包前路径安全 + 脚本识别） */
export async function scanZipArtifacts(buffer: Buffer): Promise<SkillPackageScanResult> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const sink: DirectoryScanSink = {
      files: [],
      packageJson: [],
      skillMds: [],
      manifestJson: [],
      unsafePaths: [],
    };
    for (const [name, entry] of Object.entries(zip.files)) {
      const normalized = name.replace(/\\/g, '/');
      if (!isSafePackageEntryPath(normalized)) {
        sink.unsafePaths.push(normalized);
        continue;
      }
      if (entry.dir) {
        continue;
      }
      const file: SkillGateFile = { path: normalized };
      if (!getArtifactExtension(normalized)) {
        // info 仅对不超过 4KB 的无扩展名条目采样文件头，避免解压超大条目造成内存风险
        const sizeView = entry as unknown as ZipEntrySizeView;
        const uncompressedSize = sizeView._data?.uncompressedSize ?? 0;
        if (uncompressedSize > 0 && uncompressedSize <= 4096) {
          const headBuffer = await entry.async('nodebuffer').catch(() => null);
          if (headBuffer) {
            file.head = headBuffer.subarray(0, 16).toString('latin1');
          }
        }
      }
      sink.files.push(file);
      const base = normalized.split('/').pop()?.toLowerCase() ?? '';
      if (base === 'package.json' || base === 'manifest.json' || base === 'skill.md') {
        const raw = await entry.async('string').catch(() => null);
        if (raw === null) {
          continue;
        }
        if (base === 'skill.md') {
          sink.skillMds.push(raw);
          continue;
        }
        const parsed = parseJsonSafe(raw);
        if (parsed !== null) {
          if (base === 'package.json') {
            sink.packageJson.push(parsed);
          } else {
            sink.manifestJson.push(parsed);
          }
        }
      }
    }
    const gate = evaluateSkillPackageGate({
      files: sink.files,
      packageJson: sink.packageJson,
      skillMds: sink.skillMds,
      manifestJson: sink.manifestJson,
    });
    return {
      ok: sink.unsafePaths.length === 0,
      findings: gate.findings,
      unsafePaths: sink.unsafePaths,
    };
  } catch (error) {
    return {
      ok: false,
      findings: [],
      unsafePaths: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * 校验技能包完整性（SRI）。
 * 未提供预期值时返回 skipped；格式非法或内容不一致返回 invalid / mismatch。
 */
export function checkPackageIntegrity(
  content: Buffer,
  expectedIntegrity?: string,
): SkillPackageIntegrityResult {
  if (!expectedIntegrity) {
    return { status: 'skipped' };
  }
  const verdict = verifySkillIntegrity(expectedIntegrity, content);
  if (verdict.status === 'ok') {
    return { status: 'ok', expected: verdict.expected, actual: verdict.actual };
  }
  if (verdict.status === 'missing') {
    return { status: 'skipped', actual: verdict.actual };
  }
  return { status: verdict.status, expected: verdict.expected, actual: verdict.actual };
}
