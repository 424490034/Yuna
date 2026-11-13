/**
 * skillDirScanCore — 技能目录扫描的根包裹边界。
 *
 * 普通目录直接纳入；符号链接目录仅当真实路径仍落在技能根内才纳入，
 * 防止扫描/加载跟随链接越出根目录。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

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
