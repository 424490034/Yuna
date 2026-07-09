import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'fs';
import { basename, dirname, join, resolve } from 'path';
import OpenClawSkillsListFunc from './list';
import OpenClawSkillsConfigFunc from './config';
import { safeRpc } from '../instance';

/* 技能文件最大读取字节数，避免大文件阻塞快捷列表 */
const MAX_SKILL_FILE_BYTES = 256_000;

/* 快捷技能来源优先级，P0/P1 同步使用 */
type QuickAccessPriority = 'P0' | 'P1';

interface QuickAccessSkill {
  id: string;
  name: string;
  description?: string;
  source?: string;
  sourceLabel?: string;
  baseDir?: string;
  manifestPath?: string;
  priority: QuickAccessPriority;
  tokenPreview?: string;
  enabled: boolean;
}

interface SkillListItem {
  slug?: string;
  id?: string;
  skillKey?: string;
  name?: string;
  description?: string;
  source?: string;
  sourceLabel?: string;
  baseDir?: string;
  manifestPath?: string;
  filePath?: string;
  disabled?: boolean;
  emoji?: string;
  version?: string;
  author?: string;
  bundled?: boolean;
  always?: boolean;
}

interface SkillListResponse {
  success?: boolean;
  results?: SkillListItem[];
  skills?: SkillListItem[];
  error?: string;
}

interface RuntimeSkillsStatusResponse {
  skills?: SkillListItem[];
}

interface SkillConfigValue {
  enabled?: boolean;
}

function getBundledSkillsRoot(): string | undefined {
  const manifestPath = join(process.cwd(), 'resources', 'skills', 'preinstalled-manifest.json');
  if (!existsSync(manifestPath)) return undefined;
  return dirname(manifestPath);
}

function readBundledSkills(): SkillListItem[] {
  const bundledRoot = getBundledSkillsRoot();
  if (!bundledRoot || !existsSync(bundledRoot)) return [];

  const skills: SkillListItem[] = [];
  for (const entry of readdirSync(bundledRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;

    const baseDir = join(bundledRoot, entry.name);
    const manifestPath = join(baseDir, 'SKILL.md');
    if (!existsSync(manifestPath)) continue;

    skills.push({
      id: entry.name,
      slug: entry.name,
      name: entry.name,
      source: 'bundled',
      sourceLabel: 'Built-in',
      baseDir,
      manifestPath,
    });
  }

  return skills;
}

function normalizeKey(value?: string | null): string {
  return (value || '').trim().toLowerCase();
}

function normalizePath(value?: string | null): string {
  if (!value) return '';
  try {
    return realpathSync(value);
  } catch {
    return resolve(value);
  }
}

function getSkillAliases(skill: SkillListItem): string[] {
  return [
    skill.skillKey,
    skill.id,
    skill.slug,
    skill.name,
    skill.baseDir ? basename(skill.baseDir) : undefined,
  ]
    .map((value) => normalizeKey(value))
    .filter(Boolean);
}

function getRuntimeConfig(skill: SkillListItem, configs: Record<string, SkillConfigValue>) {
  for (const alias of getSkillAliases(skill)) {
    const config = configs[alias];
    if (config) return config;
  }
  return undefined;
}

function mergeSkillLists(lists: SkillListItem[][]): SkillListItem[] {
  const merged = new Map<string, SkillListItem>();

  for (const list of lists) {
    for (const skill of list) {
      const key = getSkillAliases(skill)[0] || normalizePath(skill.baseDir) || normalizePath(skill.manifestPath);
      if (!key || merged.has(key)) continue;
      merged.set(key, skill);
    }
  }

  return [...merged.values()];
}

/* 获取技能稳定标识 */
function getSkillId(skill: SkillListItem): string {
  return skill.skillKey || skill.id || skill.slug || skill.name || '';
}

/* 判断技能来源是否属于 P0 */
function resolveSkillPriority(skill: SkillListItem): QuickAccessPriority {
  const source = (skill.source || skill.sourceLabel || '').toLowerCase();
  if (source.includes('workspace') || source.includes('openclaw') || source.includes('built-in') || source.includes('bundled')) return 'P0';
  return 'P1';
}

/* 解析技能清单文件路径 */
function resolveManifestPath(skill: SkillListItem): string | undefined {
  if (skill.manifestPath && existsSync(skill.manifestPath)) return skill.manifestPath;
  if (!skill.baseDir) return undefined;
  const manifestPath = join(skill.baseDir, 'SKILL.md');
  return existsSync(manifestPath) ? manifestPath : undefined;
}

/* 读取技能清单内容 */
function readSkillManifest(manifestPath?: string): string | undefined {
  if (!manifestPath) return undefined;
  try {
    const fileStat = statSync(manifestPath);
    if (!fileStat.isFile() || fileStat.size > MAX_SKILL_FILE_BYTES) return undefined;
    return readFileSync(manifestPath, 'utf-8');
  } catch {
    return undefined;
  }
}

/* 从 frontmatter 中读取描述 */
function parseFrontmatterDescription(content: string): string | undefined {
  if (!content.startsWith('---')) return undefined;
  const endIndex = content.indexOf('\n---', 3);
  if (endIndex === -1) return undefined;
  const frontmatter = content.slice(3, endIndex);
  const match = frontmatter.match(/^\s*description\s*:\s*(.+)\s*$/m);
  return match?.[1]?.trim().replace(/^["']|["']$/g, '') || undefined;
}

/* 从正文中读取描述 */
function parseBodyDescription(content: string): string | undefined {
  const lines = content.split(/\r?\n/);
  let inFrontmatter = false;

  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = (lines[index] ?? '').trim();
    if (index === 0 && trimmed === '---') {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter) {
      if (trimmed === '---') inFrontmatter = false;
      continue;
    }
    if (!trimmed || /^#{1,6}\s+/.test(trimmed)) continue;
    return trimmed.replace(/^[-*]\s+/, '');
  }

  return undefined;
}

/* 构建技能 token 预览内容 */
function buildTokenPreview(content?: string, description?: string): string | undefined {
  const trimmedDescription = description?.trim();
  if (!content) return trimmedDescription;
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && line !== '---')
    .filter((line) => !/^name\s*:/i.test(line))
    .filter((line) => !/^description\s*:/i.test(line));
  const preview = lines.slice(0, 8).join('\n');
  return preview || trimmedDescription;
}

export default async function () {
  let listResponse: SkillListResponse = { success: false, results: [] };
  let runtimeSkills: SkillListItem[] = [];
  let configResponse: Record<string, SkillConfigValue> = {};

  try {
    listResponse = (await OpenClawSkillsListFunc()) as SkillListResponse;
  } catch {
    // 列表获取失败时继续
  }

  try {
    const runtimeResponse = await safeRpc<RuntimeSkillsStatusResponse>('skills.status');
    runtimeSkills = runtimeResponse.skills || [];
  } catch {
    runtimeSkills = [];
  }

  try {
    configResponse = (await OpenClawSkillsConfigFunc({
      requestBody: { method: 'GET' },
    } as Parameters<typeof OpenClawSkillsConfigFunc>[0])) as Record<string, SkillConfigValue>;
  } catch {
    // 配置获取失败时继续
  }

  if (listResponse.success === false && runtimeSkills.length === 0) {
    const bundledSkills = readBundledSkills();
    if (bundledSkills.length === 0) {
      return { success: false, skills: [], error: listResponse.error || '获取快捷技能失败' };
    }
    listResponse = { success: true, results: bundledSkills };
  }

  const configs = configResponse || {};
  const remoteList = listResponse.results || listResponse.skills || [];
  const bundledList = readBundledSkills();
  const list = mergeSkillLists([runtimeSkills, remoteList, bundledList]);
  const skills: QuickAccessSkill[] = list
    .map((skill) => {
      const id = getSkillId(skill);
      const config = getRuntimeConfig(skill, configs);
      const manifestPath = resolveManifestPath(skill);
      const manifestContent = readSkillManifest(manifestPath);
      const description =
        skill.description ||
        (manifestContent
          ? parseFrontmatterDescription(manifestContent) ||
            parseBodyDescription(manifestContent)
          : undefined);
      const source = skill.source;
      const sourceLabel = skill.sourceLabel || source;
      const resolvedName = skill.name || skill.slug || id || basename(skill.baseDir || '');
      const disabled = skill.disabled === true || config?.enabled === false;

      return {
        id,
        name: resolvedName,
        description,
        source,
        sourceLabel,
        baseDir: skill.baseDir,
        manifestPath,
        priority: resolveSkillPriority(skill),
        tokenPreview: buildTokenPreview(manifestContent, description),
        enabled: !disabled,
      };
    })
    .filter((skill) => skill.id && skill.enabled)
    .sort((left, right) => {
      if (left.priority !== right.priority) return left.priority.localeCompare(right.priority);
      return left.name.localeCompare(right.name);
    });

  return { success: true, skills };
}
