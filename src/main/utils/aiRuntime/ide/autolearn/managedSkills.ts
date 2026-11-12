/**
 * managedSkills — 受管技能文件写入
 *
 * 口径：
 * - 受管技能与用户技能同库（`.yuna/skills/<slug>/SKILL.md`），技能列表可直接识别；
 * - 仅允许创建新文件或覆盖既有受管文件，绝不改写用户手写技能；
 * - 原子写入（临时文件 + rename），失败抛出由调用方降级告警。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  assertManagedSkillSlug,
  isManagedSkillContent,
  renderManagedSkill,
  type ManagedSkillDraft,
} from './autolearnCore';

/** 工作区技能库相对目录 */
export const WORKSPACE_SKILLS_DIR = path.join('.yuna', 'skills');

/** 受管技能写入结果 */
export interface ManagedSkillWriteResult {
  /** 技能标识 */
  slug: string;
  /** 写入文件绝对路径 */
  filePath: string;
  /** 是否覆盖既有受管文件 */
  updated: boolean;
}

/** 解析工作区技能库根目录 */
export function resolveWorkspaceSkillsRoot(workspaceRoot: string): string {
  return path.join(workspaceRoot, WORKSPACE_SKILLS_DIR);
}

/** 原子写入受管技能文件（拒绝覆盖用户手写技能） */
export async function writeManagedSkill(params: {
  workspaceRoot: string;
  draft: ManagedSkillDraft;
}): Promise<ManagedSkillWriteResult> {
  const slug = assertManagedSkillSlug(params.draft.slug);
  const skillsRoot = resolveWorkspaceSkillsRoot(params.workspaceRoot);
  const skillDir = path.join(skillsRoot, slug);
  const filePath = path.join(skillDir, 'SKILL.md');
  const content = renderManagedSkill({ ...params.draft, slug });
  let updated = false;
  const existing = await fs.readFile(filePath, 'utf8').catch(() => null);
  if (existing !== null) {
    if (!isManagedSkillContent(existing)) {
      throw new Error(`技能 ${slug} 已存在且非受管来源，拒绝覆盖`);
    }
    updated = true;
  }
  await fs.mkdir(skillDir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    await fs.writeFile(tmpPath, content, 'utf8');
    await fs.rename(tmpPath, filePath);
  } catch (error) {
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    throw error;
  }
  return { slug, filePath, updated };
}

/** 列举当前工作区受管技能 slug（读取 frontmatter 标记） */
export async function listManagedSkillSlugs(workspaceRoot: string): Promise<string[]> {
  const skillsRoot = resolveWorkspaceSkillsRoot(workspaceRoot);
  let entries: string[] = [];
  try {
    entries = (await fs.readdir(skillsRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
  const slugs: string[] = [];
  for (const slug of entries) {
    const raw = await fs
      .readFile(path.join(skillsRoot, slug, 'SKILL.md'), 'utf8')
      .catch(() => null);
    if (raw !== null && isManagedSkillContent(raw)) {
      slugs.push(slug);
    }
  }
  return slugs.sort();
}
