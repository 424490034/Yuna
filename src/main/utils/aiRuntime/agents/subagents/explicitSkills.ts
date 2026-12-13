// info 显式技能路径装载：把 agent 配置里的 skillPaths（可重复）解析为技能条目
// info 路径可为技能目录、skills 根目录或 SKILL.md 文件；与发现技能合并时同名替换

import * as fs from 'node:fs';
import * as nodeFs from 'node:fs/promises';
import * as nodePath from 'node:path';
import { scanSkillsFromDir } from '../../prompt/skillScan';
import type { OpenClawSkill } from '../../core/types';
import { aiLogger } from '../../../logger';

// info 计算字符串简单校验和（非加密，仅用于变更检测）
function computeChecksum(content: string): string {
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    hash = (hash << 5) - hash + content.charCodeAt(i);
    hash = hash & hash;
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

/**
 * 解析单个显式路径为技能条目：目录按技能根扫描（含根级 SKILL.md），SKILL.md 文件按其所在目录扫描。
 * 路径不存在或文件名非 SKILL.md 时记录告警并跳过。
 * @param rawPath 用户提供的路径
 */
export async function loadExplicitSkillPath(rawPath: string): Promise<OpenClawSkill[]> {
  const resolved = nodePath.resolve(rawPath);
  let stat: fs.Stats;
  try {
    stat = await nodeFs.stat(resolved);
  } catch {
    aiLogger.warn(`[explicitSkills] 技能路径不存在，已跳过: ${resolved}`);
    return [];
  }
  if (!stat.isDirectory() && nodePath.basename(resolved) !== 'SKILL.md') {
    aiLogger.warn(`[explicitSkills] 技能文件必须命名为 SKILL.md，已跳过: ${resolved}`);
    return [];
  }
  const dir = stat.isDirectory() ? resolved : nodePath.dirname(resolved);
  const result = await scanSkillsFromDir({
    dir,
    providerId: 'openclaw',
    level: 'user',
    includeSelf: true,
  });
  for (const warning of result.warnings) {
    aiLogger.warn(`[explicitSkills] ${warning}`);
  }
  // info 目录扫描可能同时收录根级与子目录技能，逐一映射为运行时技能形状
  return result.items.map((scanned) => {
    const skillDir = nodePath.dirname(scanned.path);
    const description = typeof scanned.frontmatter.description === 'string' ? scanned.frontmatter.description : '';
    return {
      slug: nodePath.basename(skillDir),
      name: scanned.name,
      description,
      systemPromptFragment: scanned.content.trim(),
      enabled: true,
      source: 'installed' as const,
      checksum: computeChecksum(scanned.content),
      skillDir,
      ...(scanned.frontmatter.inline_body === 'true' ? { inlineBody: true } : {}),
    };
  });
}

/**
 * 批量解析显式技能路径，按 slug 去重（后出现者覆盖先出现者）。
 * @param paths 路径列表（可重复）
 */
export async function loadExplicitSkillPaths(paths: readonly string[] | undefined): Promise<OpenClawSkill[]> {
  if (!paths || paths.length === 0) {
    return [];
  }
  const merged = new Map<string, OpenClawSkill>();
  for (const path of paths) {
    const skills = await loadExplicitSkillPath(path);
    for (const skill of skills) {
      merged.set(skill.slug, skill);
    }
  }
  return Array.from(merged.values());
}
