import { access, lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { homedir } from 'node:os';
import YAML from 'yaml';
import { listAgentsSnapshot } from '../../utils/agent-config';
import { expandPath, getOpenClawResolvedDir, getOpenClawSkillsDir } from '../../utils/paths';
import { getAllSkillConfigs } from '../../utils/skill-config';
import type { SkillConfigUpdates } from '../../utils/skill-config';

/** 本地技能市场元数据 */
export interface LocalSkillMarketplaceMeta {
  provider: string;
  slug?: string;
  installedVersion?: string;
  manifestPath?: string;
  originPath?: string;
}

/** 本地技能记录 */
export interface LocalSkillRecord {
  id: string;
  slug?: string;
  name: string;
  description: string;
  enabled: boolean;
  icon?: string;
  version?: string;
  author?: string;
  config?: SkillConfigUpdates;
  isCore?: boolean;
  isBundled?: boolean;
  source?: string;
  baseDir?: string;
  filePath?: string;
  marketplace?: LocalSkillMarketplaceMeta;
}

/** 技能扫描来源描述符 */
type SourceDescriptor = {
  root: string;
  source: string;
  priority: number;
  allowedSkillSlugs?: Set<string>;
};

/** 解析后的技能清单 */
type ParsedSkillManifest = {
  id: string;
  slug?: string;
  name: string;
  description: string;
  icon?: string;
  version?: string;
  author?: string;
  isCore?: boolean;
};

/** 扫描结果（含优先级） */
type ScannedSkillRecord = LocalSkillRecord & {
  priority: number;
};

/** 原始市场元数据 */
type OriginMeta = {
  provider: string;
  slug?: string;
  installedVersion?: string;
  source?: string;
};

/** manifest 元数据 */
type ManifestMeta = {
  slug?: string;
  version?: string;
  author?: string;
};

/** 预装标记元数据 */
type PreinstalledMeta = {
  slug?: string;
  version?: string;
};

/** SKILL.md 文件最大大小 */
const MAX_SKILL_FILE_BYTES = 256_000;

/** 内置技能白名单 */
const BUNDLED_OPENCLAW_SKILL_ALLOWLIST = new Set(['skill-creator']);

/**
 * 检查文件路径是否存在
 */
async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * 检查 candidatePath 是否在 rootPath 目录内
 */
function isInsideRoot(rootPath: string, candidatePath: string): boolean {
  const rel = relative(rootPath, candidatePath);
  return rel === '' || (!rel.startsWith('..') && rel !== '..');
}

/**
 * 标准化技能 Key 用于去重
 */
function normalizeKey(value?: string | null): string {
  return (value || '').trim().toLowerCase();
}

/**
 * 路径去重
 */
function dedupePaths(paths: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of paths) {
    const normalized = resolve(entry);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

/**
 * 解析 SKILL.md 的 YAML frontmatter
 */
function parseFrontmatter(content: string): Record<string, unknown> {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  try {
    const parsed = YAML.parse(match[1]);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * 从 SKILL.md 正文提取描述
 */
function parseBodyDescription(content: string): string {
  const lines = content.split(/\r?\n/);
  let inFrontmatter = false;
  let frontmatterClosed = false;

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index] ?? '';
    const trimmed = rawLine.trim();

    if (index === 0 && trimmed === '---') {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter) {
      if (trimmed === '---') {
        inFrontmatter = false;
        frontmatterClosed = true;
      }
      continue;
    }
    if (!trimmed) continue;
    if (frontmatterClosed && trimmed === '---') continue;
    if (/^#{1,6}\s+/.test(trimmed)) continue;
    return trimmed.replace(/^[-*]\s+/, '');
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^#{1,6}\s+/.test(trimmed)) {
      return trimmed.replace(/^#{1,6}\s+/, '');
    }
  }

  return 'No description available.';
}

/** 安全提取字符串值 */
function toStringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** 安全提取布尔值 */
function toBooleanValue(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * 解析 SKILL.md 技能清单
 */
async function parseSkillManifest(manifestPath: string, fallbackId: string): Promise<ParsedSkillManifest> {
  const fileStat = await stat(manifestPath);
  if (fileStat.size > MAX_SKILL_FILE_BYTES) {
    return {
      id: fallbackId,
      name: fallbackId,
      description: 'Description unavailable (SKILL.md exceeds size limit).',
    };
  }

  const content = await readFile(manifestPath, 'utf-8');
  const frontmatter = parseFrontmatter(content);
  const metadata =
    frontmatter.metadata && typeof frontmatter.metadata === 'object'
      ? (frontmatter.metadata as Record<string, unknown>)
      : {};
  const openclawMeta =
    metadata.openclaw && typeof metadata.openclaw === 'object'
      ? (metadata.openclaw as Record<string, unknown>)
      : {};

  return {
    id: toStringValue(openclawMeta.skillKey) || fallbackId,
    slug: undefined,
    name: toStringValue(frontmatter.name) || fallbackId,
    description: toStringValue(frontmatter.description) || parseBodyDescription(content),
    icon: toStringValue(openclawMeta.emoji),
    version: toStringValue(frontmatter.version),
    author: toStringValue(frontmatter.author),
    isCore: toBooleanValue(openclawMeta.always) || false,
  };
}

/**
 * 安全读取 JSON 文件
 */
async function safeReadJson<T>(filePath: string): Promise<T | null> {
  if (!(await pathExists(filePath))) return null;
  try {
    const raw = await readFile(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * 读取原始市场元数据
 */
async function readOriginMeta(skillDir: string): Promise<OriginMeta | null> {
  const parsed = await safeReadJson<Record<string, unknown>>(join(skillDir, '.clawhub', 'origin.json'));
  if (!parsed) return null;
  return {
    provider: 'clawhub',
    slug: toStringValue(parsed.slug),
    installedVersion: toStringValue(parsed.installedVersion) || toStringValue(parsed.version),
    source: toStringValue(parsed.source),
  };
}

/**
 * 读取 manifest.json 元数据
 */
async function readManifestMeta(skillDir: string): Promise<ManifestMeta | null> {
  const parsed = await safeReadJson<Record<string, unknown>>(join(skillDir, 'manifest.json'));
  if (!parsed) return null;
  return {
    slug: toStringValue(parsed.slug) || toStringValue(parsed.name),
    version: toStringValue(parsed.version),
    author: toStringValue(parsed.author),
  };
}

/**
 * 读取预装技能标记元数据
 */
async function readPreinstalledMeta(skillDir: string): Promise<PreinstalledMeta | null> {
  const parsed = await safeReadJson<Record<string, unknown>>(join(skillDir, '.yuanx-preinstalled.json'));
  if (!parsed) return null;
  return {
    slug: toStringValue(parsed.slug),
    version: toStringValue(parsed.version),
  };
}

/**
 * 安全解析根目录为真实路径
 */
async function resolveSafeRoot(root: string): Promise<string | null> {
  if (!(await pathExists(root))) return null;
  try {
    const rootStat = await stat(root);
    if (!rootStat.isDirectory()) return null;
    return await realpath(root);
  } catch {
    return null;
  }
}

/**
 * 检查单个技能目录
 * 读取 SKILL.md、元数据，构建 ScannedSkillRecord
 */
async function inspectSkillDir(
  descriptor: SourceDescriptor,
  rootRealPath: string,
  skillDir: string,
  configs: Record<string, SkillConfigUpdates>,
): Promise<ScannedSkillRecord | null> {
  const manifestPath = join(skillDir, 'SKILL.md');
  if (!(await pathExists(manifestPath))) return null;

  try {
    const skillDirRealPath = await realpath(skillDir);
    if (!isInsideRoot(rootRealPath, skillDirRealPath)) {
      return null;
    }

    const fallbackId = basename(skillDirRealPath);
    const parsedManifest = await parseSkillManifest(manifestPath, fallbackId);
    const [originMeta, manifestMeta, preinstalledMeta] = await Promise.all([
      readOriginMeta(skillDirRealPath),
      readManifestMeta(skillDirRealPath),
      readPreinstalledMeta(skillDirRealPath),
    ]);

    const skillKey = parsedManifest.id || manifestMeta?.slug || originMeta?.slug || fallbackId;
    const config = configs[skillKey] || {};
    const version = manifestMeta?.version || parsedManifest.version || originMeta?.installedVersion;
    const source = descriptor.source;
    const isBundled = source === 'openclaw-bundled' || Boolean(preinstalledMeta);
    const marketplace =
      originMeta || manifestMeta
        ? {
            provider: originMeta?.provider || (manifestMeta ? 'manifest' : source),
            slug: originMeta?.slug || manifestMeta?.slug || preinstalledMeta?.slug || fallbackId,
            installedVersion: version,
            manifestPath: manifestMeta ? join(skillDirRealPath, 'manifest.json') : undefined,
            originPath: originMeta ? join(skillDirRealPath, '.clawhub', 'origin.json') : undefined,
          }
        : undefined;

    return {
      id: skillKey,
      slug: originMeta?.slug || manifestMeta?.slug || preinstalledMeta?.slug || fallbackId,
      name: parsedManifest.name,
      description: parsedManifest.description,
      enabled: config.enabled !== false,
      icon: parsedManifest.icon || (isBundled ? '🧩' : '📦'),
      version,
      author: manifestMeta?.author || parsedManifest.author,
      config,
      isCore: parsedManifest.isCore,
      isBundled,
      source,
      baseDir: skillDirRealPath,
      filePath: manifestPath,
      marketplace,
      priority: descriptor.priority,
    };
  } catch {
    return null;
  }
}

/**
 * 扫描单个来源目录
 * 递归发现 SKILL.md 所在的技能目录
 */
async function scanRoot(
  descriptor: SourceDescriptor,
  configs: Record<string, SkillConfigUpdates>,
): Promise<ScannedSkillRecord[]> {
  const rootRealPath = await resolveSafeRoot(descriptor.root);
  if (!rootRealPath) return [];

  const skillDirs = new Set<string>();
  const rootManifest = join(descriptor.root, 'SKILL.md');
  if (await pathExists(rootManifest)) {
    skillDirs.add(descriptor.root);
  }

  try {
    const entries = await readdir(descriptor.root, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.name === 'node_modules') continue;
      const entryPath = join(descriptor.root, entry.name);
      if (entry.isDirectory()) {
        if (!descriptor.allowedSkillSlugs || descriptor.allowedSkillSlugs.has(entry.name)) {
          skillDirs.add(entryPath);
        }
        continue;
      }
      if (entry.isSymbolicLink()) {
        try {
          const symlinkStat = await lstat(entryPath);
          if (symlinkStat.isSymbolicLink()) {
            const resolved = await stat(entryPath);
            if (resolved.isDirectory()) {
              skillDirs.add(entryPath);
            }
          }
        } catch {
          // 忽略损坏的符号链接
        }
      }
    }
  } catch {
    return [];
  }

  const items = await Promise.all(
    [...skillDirs].map((skillDir) => inspectSkillDir(descriptor, rootRealPath, skillDir, configs)),
  );
  return items.filter((item): item is ScannedSkillRecord => item != null);
}

/**
 * 构建技能来源描述符列表
 * 按优先级排序：workspace > agents-skills-project > personal > managed > bundled
 * @param workspacePath 可选的项目路径；存在时其 .claude/skills 与 skills 目录提升为最高优先级
 */
async function buildDescriptors(workspacePath?: string): Promise<SourceDescriptor[]> {
  const agentsSnapshot = await listAgentsSnapshot();
  const workspaces = dedupePaths(
    agentsSnapshot.agents.map((agent) => expandPath(agent.workspace || '')).filter(Boolean),
  );

  // info 用户选中的项目路径作为最高优先级来源（.claude/skills 与 skills 均扫描）
  const projectDescriptors: SourceDescriptor[] = workspacePath
    ? [
        {
          root: join(workspacePath, '.claude', 'skills'),
          source: 'openclaw-workspace',
          priority: 0,
        },
        {
          root: join(workspacePath, 'skills'),
          source: 'agents-skills-project',
          priority: 1,
        },
      ]
    : [];

  return [
    ...projectDescriptors,
    ...workspaces.map((workspace) => ({
      root: join(workspace, 'skills'),
      source: 'openclaw-workspace',
      priority: 2,
    })),
    ...workspaces.map((workspace) => ({
      root: join(workspace, '.agents', 'skills'),
      source: 'agents-skills-project',
      priority: 3,
    })),
    {
      root: join(homedir(), '.agents', 'skills'),
      source: 'agents-skills-personal',
      priority: 4,
    },
    {
      root: getOpenClawSkillsDir(),
      source: 'openclaw-managed',
      priority: 5,
    },
    {
      root: join(getOpenClawResolvedDir(), 'skills'),
      source: 'openclaw-bundled',
      priority: 6,
      allowedSkillSlugs: BUNDLED_OPENCLAW_SKILL_ALLOWLIST,
    },
  ];
}

/**
 * 合并多个来源扫描结果
 * 按 skillKey 去重，低优先级（数字小=高优先级）覆盖高优先级
 * 排序：enabled > isCore > priority > name
 */
function mergeScannedSkills(skills: ScannedSkillRecord[]): LocalSkillRecord[] {
  const byKey = new Map<string, ScannedSkillRecord>();

  for (const skill of skills) {
    const key = normalizeKey(skill.id || skill.slug || skill.name || skill.baseDir);
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing || skill.priority < existing.priority) {
      byKey.set(key, skill);
    }
  }

  return [...byKey.values()]
    .sort((left, right) => {
      if (left.enabled !== right.enabled) {
        return left.enabled ? -1 : 1;
      }
      if (left.isCore !== right.isCore) {
        return left.isCore ? -1 : 1;
      }
      if (left.priority !== right.priority) {
        return left.priority - right.priority;
      }
      return left.name.localeCompare(right.name);
    })
    .map(({ priority: _priority, ...skill }) => skill);
}

/**
 * 列出所有本地扫描到的技能
 * 不依赖 Gateway，直接从本地文件系统扫描
 * @param workspacePath 可选的项目路径；传入时将其 .claude/skills 与 skills 作为最高优先级来源
 */
export async function listLocalSkills(workspacePath?: string): Promise<LocalSkillRecord[]> {
  const [descriptors, configs] = await Promise.all([
    buildDescriptors(workspacePath),
    getAllSkillConfigs(),
  ]);

  const discovered = await Promise.all(descriptors.map((descriptor) => scanRoot(descriptor, configs)));
  return mergeScannedSkills(discovered.flat());
}
