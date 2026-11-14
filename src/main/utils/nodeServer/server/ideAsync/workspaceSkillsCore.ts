import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { migrateLegacyAutoSkillDirs } from '../../../aiRuntime/ide/chat/extractSkillsCore';
import { listDiskSkillsCompat } from '../../../aiRuntime/ide/chat/diskSkillsCompatCore';
import {
  readMarkdownFrontmatterMeta,
  stripMarkdownFrontmatter,
} from '../../../aiRuntime/ide/chat/markdownFrontmatterCore';

/** 工作区磁盘技能固定目录（相对工作区根） */
export const DISK_SKILLS_DIR = '.yuna/skills';

/** 用户级磁盘技能固定目录（相对用户主目录；与 agent 落盘引导路径一致） */
export const USER_DISK_SKILLS_DIR = '.yuna/skills';

/** 解析 SKILL.md frontmatter 中的 name/description（统一 YAML 口径） */
function parseSkillFrontmatter(content: string): { name?: string; description?: string } {
  return readMarkdownFrontmatterMeta(content);
}

/** 扫描单个技能根目录（baseDirAbs = 技能根绝对路径；origin = 归属标记） */
async function scanSkillRoot(
  baseDirAbs: string,
  origin: 'project' | 'user',
): Promise<unknown[]> {
  const skills: unknown[] = [];
  let slugs: string[] = [];
  try {
    slugs = (await fs.readdir(baseDirAbs, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return skills;
  }
  const relPrefix = origin === 'user' ? `${USER_DISK_SKILLS_DIR}` : DISK_SKILLS_DIR;
  for (const slug of slugs) {
    const skillMdRel = `${relPrefix}/${slug}/SKILL.md`;
    try {
      const content = await fs.readFile(path.join(baseDirAbs, slug, 'SKILL.md'), 'utf-8');
      const meta = parseSkillFrontmatter(content);
      skills.push({
        // info id 前缀与渲染层约定一致：ws-skill-*（项目级）/ global-skill-*（用户级）
        id: `${origin === 'user' ? 'global-skill' : 'ws-skill'}-${slug}`,
        slug,
        name: meta.name ?? slug,
        description: meta.description ?? '',
        content: stripMarkdownFrontmatter(content),
        enabled: true,
        origin,
        skillSourceRelPath: skillMdRel,
        skillBaseDirAbs: path.join(baseDirAbs, slug),
      });
    } catch {
      continue;
    }
  }
  return skills;
}

/** 扫描工作区与用户级磁盘技能（.yuna/skills/<slug>/SKILL.md；可写根先做 auto 存量迁移；用户级同 slug 时项目级优先） */
export async function listDiskSkills(root: string): Promise<unknown[]> {
  const projectSkillsRoot = path.join(root, DISK_SKILLS_DIR);
  const userSkillsRoot = path.join(os.homedir(), USER_DISK_SKILLS_DIR);
  // info 旧版 .yuna/skills/auto/<slug> 存量惰性迁移到单层（幂等，失败静默）
  await migrateLegacyAutoSkillDirs(projectSkillsRoot);
  await migrateLegacyAutoSkillDirs(userSkillsRoot);
  const [projectSkills, userSkills] = await Promise.all([
    scanSkillRoot(projectSkillsRoot, 'project'),
    scanSkillRoot(userSkillsRoot, 'user'),
  ]);
  // info 项目级优先：同 slug 去重（渲染层展示与 agent 注入均取项目实现）
  const seen = new Set(
    projectSkills.map((s) => (s as { slug: string }).slug),
  );
  const merged = [
    ...projectSkills,
    ...userSkills.filter((s) => !seen.has((s as { slug: string }).slug)),
  ];
  // info .claude/.cursor 生态技能只读兼容（同 slug .yuna 优先；user 级 compat 同 slug 让位于全部 .yuna 实现）
  const ownedSlugs = new Set(merged.map((s) => (s as { slug: string }).slug));
  const [projectCompat, userCompat] = await Promise.all([
    listDiskSkillsCompat(root, 'project'),
    listDiskSkillsCompat(os.homedir(), 'user'),
  ]);
  for (const compat of [...projectCompat, ...userCompat]) {
    if (ownedSlugs.has(compat.slug)) {
      continue;
    }
    ownedSlugs.add(compat.slug);
    merged.push({
      id: `${compat.origin === 'user' ? 'global-skill' : 'ws-skill'}-${compat.slug}`,
      slug: compat.slug,
      name: compat.name,
      description: compat.description,
      content: compat.content,
      enabled: true,
      origin: compat.origin,
      skillSourceRelPath: `${compat.sourceDir}/${compat.skillsSubDir}/${compat.slug}/SKILL.md`,
      skillBaseDirAbs: path.join(
        compat.origin === 'user' ? os.homedir() : root,
        compat.sourceDir,
        compat.skillsSubDir,
        compat.slug,
      ),
    });
  }
  return merged;
}
