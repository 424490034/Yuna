/**
 * diskSkillsCompatCore — `.claude` / `.cursor` / `.opencode` 生态技能目录只读兼容扫描（洋葱圈 Core + 轻量 IO）
 * 语义：只读识别既有技能库（不写入、不可删除）；同 slug 冲突由调用方按 `.yuna` 优先排除
 */

import fs from 'node:fs/promises';
import path from 'node:path';

/** 兼容技能目录名（工作区/用户主目录下） */
export const COMPAT_SKILLS_DIR_NAMES = ['.claude', '.cursor', '.opencode'] as const;

/** 各兼容生态的技能子目录名候选（Claude/Cursor 复数 skills；OpenCode 官方单数 skill，兼容复数） */
const SKILLS_SUBDIR_CANDIDATES: Readonly<Record<(typeof COMPAT_SKILLS_DIR_NAMES)[number], string[]>> = {
  '.claude': ['skills'],
  '.cursor': ['skills'],
  '.opencode': ['skill', 'skills'],
};

/** 兼容技能元数据（供设置页展示与上下文注入） */
export type CompatSkillEntry = {
  slug: string;
  name: string;
  description: string;
  content: string;
  sourceDir: string;
  /** 实际命中的技能子目录名（skill/skills；消费方按此推导相对路径与可读根） */
  skillsSubDir: string;
  origin: 'project' | 'user';
};

/** 解析 SKILL.md frontmatter 中的 name/description 简单键值 */
function parseFrontmatter(content: string): { name?: string; description?: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) {
    return {};
  }
  const out: { name?: string; description?: string } = {};
  for (const line of match[1].split(/\r?\n/)) {
    const m = /^(name|description):\s*(.*)$/.exec(line.trim());
    if (m) {
      out[m[1] as 'name' | 'description'] = m[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  return out;
}

/**
 * 扫描单个兼容技能目录（`<baseRoot>/<dirName>/<skillsSubDir>/<slug>/SKILL.md`）
 * baseRoot 为工作区根或用户主目录；dirName 为 .claude/.cursor/.opencode
 */
async function scanCompatDir(
  baseRoot: string,
  dirName: string,
  origin: 'project' | 'user',
): Promise<CompatSkillEntry[]> {
  const out: CompatSkillEntry[] = [];
  const seen = new Set<string>();
  for (const skillsSubDir of SKILLS_SUBDIR_CANDIDATES[dirName as keyof typeof SKILLS_SUBDIR_CANDIDATES] ?? ['skills']) {
    const compatRoot = path.join(baseRoot, dirName, skillsSubDir);
    let slugs: string[];
    try {
      slugs = (await fs.readdir(compatRoot, { withFileTypes: true }))
        .filter((e) => e.isDirectory())
        .map((e) => e.name);
    } catch {
      continue;
    }
    for (const slug of slugs) {
      if (seen.has(slug)) {
        continue;
      }
      try {
        const content = await fs.readFile(path.join(compatRoot, slug, 'SKILL.md'), 'utf8');
        const meta = parseFrontmatter(content);
        seen.add(slug);
        out.push({
          slug,
          name: meta.name ?? slug,
          description: meta.description ?? '',
          content,
          sourceDir: dirName,
          skillsSubDir,
          origin,
        });
      } catch {
        continue;
      }
    }
  }
  return out;
}

/**
 * 扫描基础根下全部兼容技能目录（.claude → .cursor → .opencode；同 slug 首胜去重）
 * @param baseRoot 工作区根或用户主目录
 * @param origin 归属标记（透传给设置页展示）
 */
export async function listDiskSkillsCompat(
  baseRoot: string,
  origin: 'project' | 'user',
): Promise<CompatSkillEntry[]> {
  const out: CompatSkillEntry[] = [];
  const seen = new Set<string>();
  for (const dirName of COMPAT_SKILLS_DIR_NAMES) {
    for (const entry of await scanCompatDir(baseRoot, dirName, origin)) {
      if (seen.has(entry.slug)) {
        continue;
      }
      seen.add(entry.slug);
      out.push(entry);
    }
  }
  return out;
}
