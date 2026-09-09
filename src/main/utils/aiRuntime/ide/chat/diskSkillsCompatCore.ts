/**
 * diskSkillsCompatCore — `.claude` / `.cursor` 生态技能目录只读兼容扫描（洋葱圈 Core + 轻量 IO）
 * 语义：只读识别既有技能库（不写入、不可删除）；同 slug 冲突由调用方按 `.yuna` 优先排除
 */

import fs from 'node:fs/promises';
import path from 'node:path';

/** 兼容技能目录名（工作区/用户主目录下） */
export const COMPAT_SKILLS_DIR_NAMES = ['.claude', '.cursor'] as const;

/** 兼容技能元数据（供设置页展示与上下文注入） */
export type CompatSkillEntry = {
  slug: string;
  name: string;
  description: string;
  content: string;
  sourceDir: string;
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
 * 扫描单个兼容技能目录（`<baseRoot>/<dirName>/skills/<slug>/SKILL.md`）
 * baseRoot 为工作区根或用户主目录；dirName 为 .claude/.cursor
 */
async function scanCompatDir(
  baseRoot: string,
  dirName: string,
  origin: 'project' | 'user',
): Promise<CompatSkillEntry[]> {
  const compatRoot = path.join(baseRoot, dirName, 'skills');
  let slugs: string[];
  try {
    slugs = (await fs.readdir(compatRoot, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
  const out: CompatSkillEntry[] = [];
  for (const slug of slugs) {
    try {
      const content = await fs.readFile(path.join(compatRoot, slug, 'SKILL.md'), 'utf8');
      const meta = parseFrontmatter(content);
      out.push({
        slug,
        name: meta.name ?? slug,
        description: meta.description ?? '',
        content,
        sourceDir: dirName,
        origin,
      });
    } catch {
      continue;
    }
  }
  return out;
}

/**
 * 扫描基础根下全部兼容技能目录（.claude 优先于 .cursor；同 slug 首胜去重）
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
