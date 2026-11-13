/**
 * skillDirScanCore — 技能目录扫描的根包裹边界。
 *
 * 普通目录直接纳入；符号链接目录仅当真实路径仍落在技能根内才纳入，
 * 防止扫描/加载跟随链接越出根目录。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { aiLogger } from '../../../logger';

/** 已告警过的技能文件逃逸路径（同一文件仅提示一次，避免每轮扫描刷屏） */
const warnedSkillFileEscapes = new Set<string>();

/** 扫描到的技能目录条目 */
export interface SkillDirEntry {
  /** 目录名（技能 slug） */
  name: string;
  /** 目录词法路径（保留根下位置，符号链接不展开） */
  dir: string;
}

/** 路径比较形态（Windows 大小写不敏感归一） */
function normalizeForComparison(input: string): string {
  const resolved = path.resolve(input).replace(/\\/g, '/');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** 判定真实目标是否位于真实根内（含根本身） */
function isWithinRoot(realRoot: string, realTarget: string): boolean {
  const relative = path.relative(normalizeForComparison(realRoot), normalizeForComparison(realTarget));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * 列出技能根内可扫描的目录：普通目录直取；符号链接目录解析后
 * 必须仍是落在根内的目录，否则跳过（不读取根外内容）。
 * @param skillsRoot 技能根目录
 * @returns 根内技能目录条目；根不存在/不可解析时为空
 */
export async function listContainedSkillDirs(skillsRoot: string): Promise<SkillDirEntry[]> {
  let entries;
  try {
    entries = await fs.readdir(skillsRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  let realRoot: string;
  try {
    realRoot = await fs.realpath(skillsRoot);
  } catch {
    return [];
  }
  const out: SkillDirEntry[] = [];
  for (const entry of entries) {
    const dir = path.join(skillsRoot, entry.name);
    if (entry.isSymbolicLink()) {
      const realTarget = await fs.realpath(dir).catch(() => null);
      if (!realTarget || !isWithinRoot(realRoot, realTarget)) {
        continue;
      }
      const stat = await fs.stat(dir).catch(() => null);
      if (!stat?.isDirectory()) {
        continue;
      }
    } else if (!entry.isDirectory()) {
      continue;
    }
    out.push({ name: entry.name, dir });
  }
  return out;
}

/** SKILL.md 根内解析结果 */
export interface ContainedSkillFile {
  /** 根内可读文件路径；缺失或逃逸时为 null */
  filePath: string | null;
  /** 是否检测到文件符号链接逃逸技能根 */
  escaped: boolean;
}

/** 对逃逸文件告警一次（同一路径只记录首次） */
function warnSkillFileEscapeOnce(filePath: string): void {
  if (warnedSkillFileEscapes.has(filePath)) {
    return;
  }
  warnedSkillFileEscapes.add(filePath);
  aiLogger.warn(`[ide-agent] 技能文件 ${filePath} 指向技能根外，已跳过读取`);
}

/**
 * 读取前校验技能目录内 SKILL.md 的真实路径仍在技能根内。
 * @param skillsRoot 技能根目录
 * @param skillDir 技能目录
 * @returns 根内可读路径与逃逸标记
 */
export async function resolveContainedSkillFile(
  skillsRoot: string,
  skillDir: string,
): Promise<ContainedSkillFile> {
  const filePath = path.join(skillDir, 'SKILL.md');
  const targetStat = await fs.stat(filePath).catch(() => null);
  if (!targetStat?.isFile()) {
    return { filePath: null, escaped: false };
  }
  const [realRoot, realFile] = await Promise.all([
    fs.realpath(skillsRoot).catch(() => null),
    fs.realpath(filePath).catch(() => null),
  ]);
  if (!realRoot || !realFile) {
    return { filePath: null, escaped: false };
  }
  if (!isWithinRoot(realRoot, realFile)) {
    warnSkillFileEscapeOnce(filePath);
    return { filePath: null, escaped: true };
  }
  return { filePath, escaped: false };
}
