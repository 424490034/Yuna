/**
 * pluginDshProjection — 插件贡献 → DSH 运行时资产投影（镜像层）
 *
 * dsh skill-filesystem 契约（对照 @deepseek-ai/dsh-skill-filesystem 源码）：
 *   1. customSkillDirs 是扫描根：发现逻辑为 root/<child>/SKILL.md 或 root/<file>.md（两层，不递归）
 *   2. frontmatter name 必须匹配 ^[a-z0-9]+(?:-[a-z0-9]+)*$，name/description 必填非空，
 *      遗留别名（modelInvocable 等）直接拒绝
 *
 * claude 插件的 SKILL.md 不保证满足 2（展示名大小写/空格常见），且 yuna 侧
 * skillBaseDirAbs 是含 SKILL.md 的目录本身（语义 1 的子目录而非根）。
 * 因此投影走镜像：把技能目录递归复制到 yuna 托管镜像（保留相对资源引用），
 * 重写 SKILL.md frontmatter 为 dsh 合规最小集（name/description/whenToUse），
 * 镜像根目录进入 customSkillDirs。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { stripSimpleFrontmatter } from './pluginMarkdown';
import type { PluginRuntimeState } from './pluginRuntimeService';
import type { PluginSkillItem } from './pluginContribution';

/** 镜像根目录名（userData/dsh/yuna-skill-mirror） */
const MIRROR_ROOT_SEGMENT = 'yuna-skill-mirror';

/** dsh 技能名合法字符（对照 dsh-skill SKILL_NAME 正则的小写连字符形态） */
const DSH_SLUG_SAFE = /[^a-z0-9]+/g;

/**
 * 归一化目录名为 dsh 技能名（小写字母数字连字符分段）
 * @returns 归一化失败（空串）返回 null
 */
export function sanitizeDshSkillSlug(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(DSH_SLUG_SAFE, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * 从插件运行态规划镜像条目（纯函数）
 * @returns 每技能一条：镜像归属键（贡献键）、归一化 slug、源目录
 */
export function planDshSkillMirrorEntries(state: PluginRuntimeState): Array<{
  contributionKey: string;
  slug: string;
  sourceDir: string;
}> {
  const out: Array<{ contributionKey: string; slug: string; sourceDir: string }> = [];
  const seen = new Set<string>();
  for (const skill of state.skills) {
    // info agents 贡献（pluginSourceKind: agent）无独立技能目录结构，跳过
    if (skill.pluginSourceKind === 'agent' || !skill.skillBaseDirAbs) {
      continue;
    }
    const slug = sanitizeDshSkillSlug(skill.slug || path.basename(skill.skillBaseDirAbs));
    if (!slug) {
      continue;
    }
    const contributionKey = mirrorKeyOfSkill(skill);
    const dedupe = `${contributionKey}:${slug}`;
    if (seen.has(dedupe)) {
      continue;
    }
    seen.add(dedupe);
    out.push({ contributionKey, slug, sourceDir: skill.skillBaseDirAbs });
  }
  return out.sort((a, b) => `${a.contributionKey}/${a.slug}`.localeCompare(`${b.contributionKey}/${b.slug}`));
}

/** 镜像归属键（插件名 + 根目录短哈希，避免重名插件互踩与路径非法字符） */
function mirrorKeyOfSkill(skill: PluginSkillItem): string {
  const base = sanitizeDshSkillSlug(skill.pluginSourceName ?? 'plugin') ?? 'plugin';
  return `${base}-${shortHash(skill.pluginRootAbs ?? skill.skillBaseDirAbs ?? '')}`;
}

/** 短哈希（djb2 变体，镜像目录名用，非安全场景） */
function shortHash(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

/** 镜像根目录（userData/dsh/yuna-skill-mirror） */
function mirrorRootPath(): string {
  return path.join(app.getPath('userData'), 'dsh', MIRROR_ROOT_SEGMENT);
}

/**
 * 重建单技能镜像（递归复制 + SKILL.md frontmatter 重写）
 * @returns 镜像技能目录；源缺失/复制失败返回 null
 */
async function mirrorSkillDir(entry: { contributionKey: string; slug: string; sourceDir: string }): Promise<string | null> {
  if (!fs.existsSync(entry.sourceDir) || !fs.statSync(entry.sourceDir).isDirectory()) {
    return null;
  }
  const destDir = path.join(mirrorRootPath(), entry.contributionKey, entry.slug);
  await fsp.rm(destDir, { recursive: true, force: true });
  await fsp.cp(entry.sourceDir, destDir, { recursive: true, force: true });
  const rewritten = await rewriteSkillMarkdown(path.join(destDir, 'SKILL.md'), entry.slug);
  if (!rewritten) {
    return null;
  }
  return destDir;
}

/** 重写镜像 SKILL.md：frontmatter 重建为 dsh 合规最小集（name/description/whenToUse） */
async function rewriteSkillMarkdown(mirrorMdPath: string, slug: string): Promise<boolean> {
  let raw: string;
  try {
    raw = await fsp.readFile(mirrorMdPath, 'utf8');
  } catch {
    return false;
  }
  const { body, meta } = stripSimpleFrontmatter(raw);
  const description = meta.description?.trim() || `yuna plugin skill ${slug}`;
  const whenToUse = meta.whenToUse?.trim();
  // info JSON 字符串即合法 YAML 双引号标量：描述含冒号/引号时无需自行转义
  const lines = ['---', `name: ${slug}`, `description: ${JSON.stringify(description)}`];
  if (whenToUse) {
    lines.push(`whenToUse: ${JSON.stringify(whenToUse)}`);
  }
  lines.push('---', '', body.trim(), '');
  await fsp.writeFile(mirrorMdPath, lines.join('\n'), 'utf8');
  return true;
}

/**
 * 物化镜像并返回 customSkillDirs 根列表（镜像贡献键目录）
 * 全量重建镜像（技能目录小；连接建立非热路径），部分失败跳过不阻塞
 */
export async function collectDshSkillDirs(state: PluginRuntimeState): Promise<string[]> {
  const plan = planDshSkillMirrorEntries(state);
  const roots = new Set<string>();
  for (const entry of plan) {
    try {
      const mirrored = await mirrorSkillDir(entry);
      if (mirrored) {
        roots.add(path.join(mirrorRootPath(), entry.contributionKey));
      }
    } catch {
      // info 单技能镜像失败跳过（fail-soft），不阻塞其余技能投影
    }
  }
  return [...roots].sort();
}

/**
 * 提取 DSH 技能目录（快捷入口：内部查询插件运行态后物化镜像）
 * @param workspaceRoot 工作区根（null 表示无工作区）
 * @returns 镜像根目录绝对路径列表（customSkillDirs 语义）
 */
export async function collectDshSkillDirsForWorkspace(workspaceRoot: string | null): Promise<string[]> {
  const { getPluginRuntimeState } = await import('./pluginRuntimeService');
  const state = await getPluginRuntimeState(workspaceRoot);
  return collectDshSkillDirs(state);
}
