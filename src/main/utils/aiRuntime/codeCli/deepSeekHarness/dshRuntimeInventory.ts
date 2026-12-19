// info DSH 运行时资产反向盘点（方案3）：扫描 ~/.dsh 已装插件（profile bundle）与已装技能
// info 只读扫描，供 yuna 面板展示用户在 DSH Web 侧安装的资产；失败降级为空清单
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** DSH 已装插件项（profile bundle 粒度） */
export interface DshInstalledPlugin {
  /** npm 包名（@deepseek-ai/xxx 或第三方） */
  name: string;
  /** 已装版本（package.json version，缺省 unknown） */
  version: string;
  /** 是否已激活（dsh.profile.bundles 内声明） */
  active: boolean;
  /** 所属 profile 名（如 web） */
  profile: string;
}

/** DSH 已装技能项 */
export interface DshInstalledSkill {
  /** 技能名（SKILL.md frontmatter name，缺省目录名） */
  name: string;
  /** 描述（frontmatter description，缺省空串） */
  description: string;
  /** 来源根类型（user-dsh = $DSH_HOME/skills；custom = patch 声明的自定义目录） */
  source: 'user-dsh' | 'custom';
  /** 技能目录绝对路径 */
  dir: string;
}

/** 盘点结果（插件 + 技能，均按名称排序） */
export interface DshRuntimeInventory {
  plugins: DshInstalledPlugin[];
  skills: DshInstalledSkill[];
}

/** 默认 DSH home（与托管服务 deepSeekHarnessConfigDir 同口径语义） */
function defaultDshHome(): string {
  return path.join(os.homedir(), '.dsh');
}

// info DSH 技能名合法形态（kebab-case，非法 frontmatter 名以目录名兜底展示）
const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** 读取 JSON 文件（缺失/非法返回 null） */
function readJsonFile<T>(filePath: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

/**
 * 扫描指定 profile 的已装插件（package.json dependencies + dsh.profile.bundles 激活表）
 * @returns 插件列表（按名称排序）；profile 目录/清单缺失返回空
 */
function scanProfilePlugins(dshHome: string, profile: string): DshInstalledPlugin[] {
  const profileDir = path.join(dshHome, 'profiles', profile);
  const manifest = readJsonFile<{
    dependencies?: Record<string, unknown>;
    dsh?: { profile?: { bundles?: unknown } };
  }>(path.join(profileDir, 'package.json'));
  if (!manifest) return [];
  const dependencies = Object.keys(manifest.dependencies ?? {});
  const rawBundles = manifest.dsh?.profile?.bundles;
  const activeBundles = new Set(
    Array.isArray(rawBundles) ? rawBundles.filter((b): b is string => typeof b === 'string') : [],
  );
  return dependencies
    .map((name) => {
      const pkg = readJsonFile<{ version?: unknown }>(
        path.join(profileDir, 'node_modules', name, 'package.json'),
      );
      return {
        name,
        version: typeof pkg?.version === 'string' ? pkg.version : 'unknown',
        active: activeBundles.has(name),
        profile,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * 从单技能根目录提取技能项（DSH 发现规则：根/<子目录>/SKILL.md 或 根/<name>.md，两层不递归）
 * user-dsh 根跳过 .system 子目录（DSH 内置技能语义）
 */
async function scanSkillRoot(
  root: string,
  source: DshInstalledSkill['source'],
): Promise<DshInstalledSkill[]> {
  let dirents: fs.Dirent[];
  try {
    dirents = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: DshInstalledSkill[] = [];
  for (const entry of dirents) {
    // info 平铺式：根下直接 *.md（SKILL.md 自身除外，它不是独立技能）
    if (entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'SKILL.md') {
      const parsed = await parseSkillFrontmatter(path.join(root, entry.name), source, path.join(root, entry.name));
      if (parsed) out.push(parsed);
      continue;
    }
    if (!entry.isDirectory()) continue;
    // info user-dsh 根的 .system 为 DSH 内置技能，不作为用户资产展示
    if (source === 'user-dsh' && entry.name === '.system') continue;
    const skillDir = path.join(root, entry.name);
    if (!fs.existsSync(path.join(skillDir, 'SKILL.md'))) continue;
    const parsed = await parseSkillFrontmatter(path.join(skillDir, 'SKILL.md'), source, skillDir);
    if (parsed) out.push(parsed);
  }
  return out;
}

/** 解析 SKILL.md frontmatter 的 name/description（缺失时 name 回落目录名） */
async function parseSkillFrontmatter(
  mdPath: string,
  source: DshInstalledSkill['source'],
  dir: string,
): Promise<DshInstalledSkill | null> {
  let raw: string;
  try {
    raw = await fsp.readFile(mdPath, 'utf8');
  } catch {
    return null;
  }
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  const frontmatter = match?.[1] ?? '';
  const nameMatch = /^name:\s*(.+)$/m.exec(frontmatter);
  const descMatch = /^description:\s*(.+)$/m.exec(frontmatter);
  const rawName = nameMatch?.[1]?.trim().replace(/^["']|["']$/g, '') ?? '';
  const name = SKILL_NAME_RE.test(rawName) ? rawName : path.basename(dir);
  const rawDesc = descMatch?.[1]?.trim().replace(/^["']|["']$/g, '') ?? '';
  return { name, description: rawDesc, source, dir };
}

/**
 * 盘点 DSH 运行时资产（只读；任一子扫描失败降级为空，不抛错）
 * @param dshHome DSH home 目录（缺省 ~/.dsh）
 * @param profiles 待扫描 profile 列表（缺省 web）
 */
export async function collectDshRuntimeInventory(
  dshHome: string = defaultDshHome(),
  profiles: readonly string[] = ['web'],
): Promise<DshRuntimeInventory> {
  const plugins: DshInstalledPlugin[] = [];
  for (const profile of profiles) {
    plugins.push(...scanProfilePlugins(dshHome, profile));
  }

  // info 技能扫描：user-dsh 根（$DSH_HOME/skills，跳过 .system）
  const skills: DshInstalledSkill[] = [];
  const userRoot = path.join(dshHome, 'skills');
  skills.push(...(await scanSkillRoot(userRoot, 'user-dsh')));

  // info custom 源：解析 web profile patch 中 skill-filesystem 实例行的 customSkillDirs
  const patchPath = path.join(dshHome, 'profiles', 'web', 'cordis.patch.yml');
  skills.push(...(await scanPatchCustomSkillDirs(patchPath)));

  return {
    plugins,
    skills: skills.sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// info patch 中 skill-filesystem 实例行的识别标记（与 config.ts 写入侧约定一致）
const PATCH_SKILL_FS_IDS = new Set(['skill-filesystem-yuna']);

/**
 * 解析 web profile patch 中本应用注入的 skill-filesystem 实例行 customSkillDirs
 * 仅识别本应用写入的固定 id（用户手写的其它实例不纳入展示，避免误读外部目录）
 */
async function scanPatchCustomSkillDirs(patchPath: string): Promise<DshInstalledSkill[]> {
  let raw: string;
  try {
    raw = await fsp.readFile(patchPath, 'utf8');
  } catch {
    return [];
  }
  // info 轻量文本提取（避免引入 yaml 依赖的完整解析；字段由本应用 renderProfilePatch 生成，格式稳定）
  const dirs: string[] = [];
  let inManagedEntry = false;
  let inCustomDirs = false;
  for (const line of raw.split(/\r?\n/)) {
    const idMatch = /^\s*-\s*id:\s*(\S+)\s*$/.exec(line);
    if (idMatch) {
      inManagedEntry = PATCH_SKILL_FS_IDS.has(idMatch[1]);
      inCustomDirs = false;
      continue;
    }
    if (!inManagedEntry) continue;
    if (/^\s+customSkillDirs:\s*$/.test(line)) {
      inCustomDirs = true;
      continue;
    }
    const dirItem = /^\s+-\s+(.+)$/.exec(line);
    if (inCustomDirs && dirItem) {
      const dir = dirItem[1].trim().replace(/^["']|["']$/g, '');
      if (dir) dirs.push(dir);
    }
  }
  const out: DshInstalledSkill[] = [];
  for (const dir of dirs) {
    out.push(...(await scanSkillRoot(dir, 'custom')));
  }
  return out;
}
