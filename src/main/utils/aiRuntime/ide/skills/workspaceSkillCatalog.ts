/**
 * workspaceSkillCatalog — 工作区磁盘技能统一扫描器（设置页与运行时共用）。
 *
 * 来源根由调用方传入的 root 现算（祖先 walk-up + 用户级 + 兼容生态目录 + Claude marketplace
 * + 自定义目录），结果缓存失效交给调用方；设置页与会话看到同一份候选集合。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { isSkillProviderId, type SkillProviderId } from '../../../../../shared/ide/skillProviders';
import { loadInstalledSkills } from '../../prompt/installedSkills';
import { buildSkillSourceTable, loadSkills, setActiveSkills } from '../../prompt/skills';
import type { Skill, SkillWarning } from '../../prompt/skillTypes';
import { migrateLegacyManagedSkills } from '../autolearn/managedSkills';
import { stripFrontmatter, type AgentPrepSkill } from '../chat/agentMessagePrepCore';
import { migrateLegacyAutoSkillDirs } from '../chat/extractSkillsCore';
import { getOpenClawResolvedDir } from '../../../openclaw/utils/paths';

/** 技能正文截断上限（与运行时装配口径一致） */
const SKILL_BODY_MAX_CHARS = 80_000;

/** 用户级技能根目录（相对用户主目录） */
const USER_SKILLS_DIR = '.yuna/skills';

/** provider → agent 能力源归一表（.yuna 双级独立整源；生态目录归 legacy；openclaw/plugin 归 plugin） */
const AGENT_SKILL_SOURCE_BY_PROVIDER: Record<SkillProviderId, AgentPrepSkill['source']> = {
  workspace: 'workspace',
  managed: 'workspace',
  user: 'user',
  claude: 'legacy',
  cursor: 'legacy',
  opencode: 'legacy',
  plugin: 'plugin',
  openclaw: 'plugin',
  builtin: 'legacy',
  codex: 'legacy',
  agents: 'workspace',
  github: 'workspace',
  'claude-plugins': 'legacy',
  skillshare: 'workspace',
};

/** 扩展 provider → agent 能力源归一表（来源表新增目录沿用同一整源口径） */
const AGENT_SKILL_SOURCE_BY_EXTENDED_PROVIDER: Readonly<
  Record<string, AgentPrepSkill['source']>
> = Object.freeze({
  native: 'workspace',
  custom: 'user',
  skillshare: 'plugin',
  codex: 'legacy',
  agents: 'legacy',
  github: 'legacy',
  'claude-plugins': 'plugin',
});

/** 共享扫描器选项 */
export interface LoadWorkspaceDiskSkillsOptions {
  /** 设置域自定义技能目录（缺省不读取设置） */
  customDirectories?: readonly string[];
  /** 是否回填进程级技能快照（运行时 true；设置页只读查询 false） */
  publishActiveSkills?: boolean;
}

/** 共享扫描器结果 */
export interface WorkspaceDiskSkillsResult {
  /** 运行时装配用技能条目（含正文） */
  skills: AgentPrepSkill[];
  /** 原始发现结果（设置页映射用） */
  rawSkills: Skill[];
  /** 发现警告 */
  warnings: SkillWarning[];
  /** 实际参与扫描的来源目录（缓存失效依据） */
  sourceDirs: string[];
}

/** 设置页磁盘技能条目 */
export interface DiskSkillCatalogEntry {
  /** 渲染层稳定 id（ws-skill-* / global-skill-*） */
  id: string;
  /** 技能标识（目录基名） */
  slug: string;
  /** 展示名 */
  name: string;
  /** 描述 */
  description: string;
  /** 正文（frontmatter 已剥离） */
  content: string;
  /** 默认启用（覆盖开关由设置层应用） */
  enabled: boolean;
  /** 归属层级 */
  origin: 'project' | 'user';
  /** 相对工作区或用户主目录的 SKILL.md 路径（正斜杠） */
  skillSourceRelPath: string;
  /** 技能目录绝对路径 */
  skillBaseDirAbs: string;
}

/**
 * Skill 规范形状 → agent 轮次技能条目（正文按文件路径回读截断；读取失败跳过）
 */
async function toAgentPrepSkill(skill: Skill): Promise<AgentPrepSkill | undefined> {
  const rawProvider = skill._source?.provider;
  const provider: SkillProviderId = isSkillProviderId(rawProvider) ? rawProvider : 'claude';
  const source =
    (isSkillProviderId(rawProvider)
      ? AGENT_SKILL_SOURCE_BY_PROVIDER[rawProvider]
      : rawProvider
        ? AGENT_SKILL_SOURCE_BY_EXTENDED_PROVIDER[rawProvider]
        : undefined) ?? (provider === 'claude' ? 'legacy' : AGENT_SKILL_SOURCE_BY_PROVIDER[provider]);
  let content: string;
  try {
    const pluginRoot = skill.containRoot;
    const rawBody = stripFrontmatter(await fs.readFile(skill.filePath, 'utf-8'));
    content = (pluginRoot ? rawBody.replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, pluginRoot) : rawBody).slice(
      0,
      SKILL_BODY_MAX_CHARS,
    );
  } catch {
    return undefined;
  }
  const prep: Omit<AgentPrepSkill, 'provider'> & { provider?: string; pluginRootAbs?: string } = {
    slug: path.basename(skill.baseDir),
    content,
    ...(skill.name ? { name: skill.name } : {}),
    ...(skill.description ? { description: skill.description } : {}),
    skillDir: skill.baseDir,
    ...(skill.hide ? { hide: true } : {}),
    ...(skill.inlineBody ? { inlineBody: true } : {}),
    source,
    provider,
    ...(skill.containRoot ? { pluginRootAbs: skill.containRoot } : {}),
  };
  if (rawProvider && !isSkillProviderId(rawProvider)) {
    prep.provider = rawProvider;
  }
  return prep as AgentPrepSkill;
}

/**
 * 扫描工作区 + 用户级磁盘技能候选（统一走 loadSkills 发现层）
 *
 * @param root 工作区根
 * @param options 自定义目录与进程快照回填开关
 * @returns 技能、原始发现结果、警告与来源目录
 */
export async function loadWorkspaceDiskSkillsShared(
  root: string,
  options?: LoadWorkspaceDiskSkillsOptions,
): Promise<WorkspaceDiskSkillsResult> {
  const home = os.homedir();
  await migrateLegacyAutoSkillDirs(path.join(root, '.yuna', 'skills'));
  await migrateLegacyAutoSkillDirs(path.join(home, USER_SKILLS_DIR));
  await migrateLegacyManagedSkills(root);
  const table = await buildSkillSourceTable({
    root,
    home,
    customDirectories: [...(options?.customDirectories ?? [])],
    extraSources: [
      { dir: path.join(home, '.openclaw', 'skills'), provider: 'openclaw', level: 'user' },
      { dir: path.join(getOpenClawResolvedDir(), 'skills'), provider: 'openclaw', level: 'project' },
    ],
  });
  const loaded = await loadSkills({
    sources: table.sources,
    customDirectories: table.customDirectories,
    enableClaudeUser: true,
    userSourceOptIns: { user: true, cursor: true, opencode: true },
  });
  if (options?.publishActiveSkills) {
    setActiveSkills(loaded.skills);
  }
  const prepSkills = (
    await Promise.all(loaded.skills.map((skill) => toAgentPrepSkill(skill)))
  ).filter((skill): skill is AgentPrepSkill => skill !== undefined);
  // info openclaw 启停收口：installed 偏好链 disabled 的 slug 一律过滤
  let blockedSlugs: Set<string> | undefined;
  try {
    const installed = await loadInstalledSkills();
    blockedSlugs = new Set(
      installed.filter((skill) => !skill.enabled).map((skill) => skill.slug.toLowerCase()),
    );
  } catch {
    blockedSlugs = undefined;
  }
  const merged = prepSkills.filter(
    (skill) =>
      skill.provider !== 'openclaw' ||
      blockedSlugs === undefined ||
      !blockedSlugs.has(skill.slug.toLowerCase()),
  );
  for (const skill of merged) {
    if (skill.provider === 'workspace' && skill.slug.startsWith('auto-learn-')) {
      skill.provider = undefined;
      skill.source = 'legacy';
    }
  }
  const sourceDirs = [
    ...table.sources.map((source) => source.dir),
    ...table.customDirectories,
  ];
  return { skills: merged, rawSkills: loaded.skills, warnings: loaded.warnings, sourceDirs };
}

/** 取文件相对根路径（不在根内返回 null） */
function relativeIfInside(baseRoot: string, absPath: string): string | null {
  const relativePath = path.relative(path.resolve(baseRoot), absPath);
  if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    return null;
  }
  return relativePath.replace(/\\/g, '/');
}

/**
 * 设置页用磁盘技能清单：与运行时共用同一扫描器，按工作区/用户归属映射为 UI 条目
 *
 * @param root 工作区根
 * @param options 自定义目录
 * @returns 磁盘技能条目（项目优先、同 slug 去重）
 */
export async function listWorkspaceDiskSkillsForSettings(
  root: string,
  options?: { customDirectories?: readonly string[] },
): Promise<DiskSkillCatalogEntry[]> {
  const home = os.homedir();
  const loaded = await loadWorkspaceDiskSkillsShared(root, {
    customDirectories: options?.customDirectories,
    publishActiveSkills: false,
  });
  const prepByKey = new Map(
    loaded.skills.map((skill) => [`${skill.slug}\u0000${skill.skillDir ?? ''}`, skill]),
  );
  const entries: DiskSkillCatalogEntry[] = [];
  for (const skill of loaded.rawSkills) {
    const level = skill._source?.level === 'user' ? 'user' : 'project';
    const baseRoot = level === 'user' ? home : root;
    const rel = relativeIfInside(baseRoot, skill.filePath);
    if (!rel) {
      continue;
    }
    const prep = prepByKey.get(`${path.basename(skill.baseDir)}\u0000${skill.baseDir}`);
    entries.push({
      id: `${level === 'user' ? 'global-skill' : 'ws-skill'}-${path.basename(skill.baseDir)}`,
      slug: path.basename(skill.baseDir),
      name: skill.name || path.basename(skill.baseDir),
      description: skill.description ?? '',
      content: prep?.content ?? '',
      enabled: true,
      origin: level,
      skillSourceRelPath: rel,
      skillBaseDirAbs: skill.baseDir,
    });
  }
  entries.sort((left, right) => {
    if (left.origin !== right.origin) {
      return left.origin === 'project' ? -1 : 1;
    }
    return left.name.localeCompare(right.name) || left.skillBaseDirAbs.localeCompare(right.skillBaseDirAbs);
  });
  const seen = new Set<string>();
  const deduped: DiskSkillCatalogEntry[] = [];
  for (const entry of entries) {
    if (seen.has(entry.slug)) {
      continue;
    }
    seen.add(entry.slug);
    deduped.push(entry);
  }
  return deduped;
}
