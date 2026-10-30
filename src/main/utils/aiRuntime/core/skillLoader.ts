import * as fs from 'fs';
import * as path from 'path';
import { getAllSkillConfigs } from '../../openclaw/utils/skill-config';
import { getOpenClawResolvedDir } from '../../openclaw/utils/paths';
import { SkillManagerStore } from '../../nodeServer/store/ai/skillManager';
import { aiLogger } from '../../logger';
import { AiRuntimeError, type OpenClawSkill } from './types';

// info 用户 Skills 目录路径（优先级最高，包含 YuanX 预装 + 用户自装）
const SKILLS_DIR = path.join(
  process.env.HOME || process.env.USERPROFILE || '~',
  '.openclaw',
  'skills',
);

// info OpenClaw 内置 Skills 目录路径（仅白名单中的 skill 会被加载）
// info 与 trimBundledOpenClawSkills 的清理策略保持一致
function getBundledSkillsDir(): string {
  return path.join(getOpenClawResolvedDir(), 'skills');
}

// info 解析 SKILL.md 文件的 YAML frontmatter
// info frontmatter 格式：以 --- 开头和结尾的 YAML 块
function parseSkillFrontmatter(
  content: string,
): { name: string; description: string } | null {
  if (!content.startsWith('---')) {
    return null;
  }

  const endIndex = content.indexOf('\n---', 3);
  if (endIndex === -1) {
    return null;
  }

  const frontmatter = content.slice(4, endIndex);

  // info 解析 name 字段
  const nameMatch = frontmatter.match(/^\s*name\s*:\s*(.+)\s*$/m);
  const name = nameMatch?.[1]?.trim().replace(/^["']|["']$/g, '') ?? '';

  // info 解析 description 字段
  const descMatch = frontmatter.match(/^\s*description\s*:\s*(.+)\s*$/m);
  const description = descMatch?.[1]?.trim().replace(/^["']|["']$/g, '') ?? '';

  if (!name) {
    return null;
  }

  return { name, description };
}

// info 提取 SKILL.md 的 body 部分（排除 frontmatter），作为 systemPromptFragment
function extractSkillBody(content: string): string {
  if (!content.startsWith('---')) {
    return content;
  }

  const endIndex = content.indexOf('\n---', 3);
  if (endIndex === -1) {
    return content;
  }

  // info 跳过分隔符
  const nextLineStart = content.indexOf('\n', endIndex + 4);
  if (nextLineStart === -1) {
    return '';
  }

  return content.slice(nextLineStart + 1).trim();
}

// info 计算字符串的简单校验和（非加密用途，仅用于变更检测）
function computeChecksum(content: string): string {
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    const char = content.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // info Convert to 32bit integer
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

// info 从指定目录加载单个 Skill
// info defaultSource: 该目录的默认来源标签（用户目录由 .yuanx-preinstalled.json 推导，内置目录固定 bundled）
function loadSkillFromDir(
  dirPath: string,
  defaultSource: OpenClawSkill['source'] = 'installed',
): OpenClawSkill | null {
  const skillMdPath = path.join(dirPath, 'SKILL.md');

  if (!fs.existsSync(skillMdPath)) {
    return null;
  }

  const content = fs.readFileSync(skillMdPath, 'utf-8');
  const frontmatter = parseSkillFrontmatter(content);

  if (!frontmatter) {
    aiLogger.warn(
      `[skillLoader] SKILL.md 缺少有效的 frontmatter: ${skillMdPath}`,
    );
    return null;
  }

  const systemPromptFragment = extractSkillBody(content);
  const checksum = computeChecksum(content);

  // info Skill slug 使用目录名
  const slug = path.basename(dirPath);

  // info 判断来源：内置目录固定 bundled；用户目录按 yuanx-preinstalled 标记推导
  let source = defaultSource;
  if (defaultSource !== 'bundled') {
    const preinstalledMarkPath = path.join(dirPath, '.yuanx-preinstalled.json');
    if (fs.existsSync(preinstalledMarkPath)) {
      source = 'managed';
    }
  }

  // info 内置 Skill 默认启用（仅在 inheritOpenclaw=true 时才会被加载）
  const defaultEnabled = true;

  return {
    slug,
    name: frontmatter.name,
    description: frontmatter.description,
    systemPromptFragment,
    enabled: defaultEnabled,
    source,
    checksum,
    // info 技能基目录：skill:// 协议寻址（正文与子资源按需读取）依赖
    skillDir: dirPath,
  };
}

// info 加载 openclaw Skills 列表（多源合并）
// info 源1（优先级高）: ~/.openclaw/skills/（YuanX 预装 + 用户自装）
// info 源2（优先级低）: <openclaw>/skills/（OpenClaw 内置，仅白名单 skill-creator）
// info 合并规则：按 slug 去重，用户目录已存在的 skill 不会被内置版本覆盖
// info 启用状态：openclaw.json 的 skills.entries 覆盖默认值
export async function loadOpenClawSkills(): Promise<OpenClawSkill[]> {
  // info 获取 openclaw.json 中的 Skills 配置（异步读取）
  let skillConfigs: Record<string, { enabled?: boolean }> = {};
  try {
    skillConfigs = await getAllSkillConfigs();
  } catch {
    aiLogger.warn(
      '[skillLoader] 无法读取 openclaw.json Skills 配置，使用默认值',
    );
  }

  // info 读取 UI 继承开关（SQLite）
  // info inheritOpenclaw=true 时加载 bundled skill 并默认启用进 system prompt
  // info inheritOpenclaw=false 时不加载 bundled skill
  let inheritOpenclaw = true;
  try {
    inheritOpenclaw = await SkillManagerStore.getInherit();
  } catch {
    aiLogger.warn('[skillLoader] 无法读取继承开关，使用默认值 true');
  }

  // info 读取 SQLite 中的 Skill 偏好（UI 开关）
  // info 优先级：SQLite 偏好 > openclaw.json > 默认值
  let sqlitePrefs: Map<string, boolean> = new Map();
  try {
    const allPrefs = await SkillManagerStore.getAllPreferences();
    sqlitePrefs = new Map(allPrefs.map((p) => [p.slug, p.enabled]));
  } catch {
    aiLogger.warn('[skillLoader] 无法读取 SQLite Skill 偏好，使用默认值');
  }

  // info 按 slug 去重的合并表：用户目录优先级高于内置目录
  const mergedMap = new Map<string, OpenClawSkill>();

  // info 源1：扫描用户目录 ~/.openclaw/skills/
  if (fs.existsSync(SKILLS_DIR)) {
    let userEntries: fs.Dirent[];
    try {
      userEntries = fs.readdirSync(SKILLS_DIR, { withFileTypes: true });
    } catch (error) {
      throw new AiRuntimeError(
        'AIRUNTIME_SKILL_LOAD_FAILED',
        `无法读取 Skills 目录: ${SKILLS_DIR}`,
        String(error),
      );
    }

    for (const entry of userEntries) {
      if (!entry.isDirectory()) {
        continue;
      }

      const skill = loadSkillFromDir(
        path.join(SKILLS_DIR, entry.name),
        'installed',
      );
      if (!skill) {
        continue;
      }

      // info 应用启用/禁用偏好：SQLite > openclaw.json > 默认值
      const sqlitePref = sqlitePrefs.get(skill.slug);
      if (sqlitePref !== undefined) {
        skill.enabled = sqlitePref;
      } else {
        const config = skillConfigs[skill.slug];
        if (config && config.enabled !== undefined) {
          skill.enabled = config.enabled;
        }
      }

      mergedMap.set(skill.slug, skill);
    }
  } else {
    aiLogger.info('[skillLoader] 用户 Skills 目录不存在，跳过用户源扫描');
  }

  // info 源2：扫描 OpenClaw 内置目录 <openclaw>/skills/
  // info 始终加载（保持 rawMap 完整供 SkillManager 分区），但 inheritOpenclaw=false 时强制 enabled=false
  // info 用户目录已存在的 slug 不会被覆盖（用户优先级高）
  const bundledDir = getBundledSkillsDir();
  if (fs.existsSync(bundledDir)) {
    let bundledEntries: fs.Dirent[];
    try {
      bundledEntries = fs.readdirSync(bundledDir, { withFileTypes: true });
    } catch (error) {
      aiLogger.warn(
        `[skillLoader] 无法读取内置 Skills 目录: ${bundledDir} - ${String(error)}`,
      );
      bundledEntries = [];
    }

    let bundledLoaded = 0;
    for (const entry of bundledEntries) {
      if (!entry.isDirectory()) {
        continue;
      }

      const slug = entry.name;

      // info 用户目录已存在则跳过（用户优先级高，不覆盖）
      if (mergedMap.has(slug)) {
        continue;
      }

      const skill = loadSkillFromDir(path.join(bundledDir, slug), 'bundled');
      if (!skill) {
        continue;
      }

      if (inheritOpenclaw) {
        // info 继承开关开启：应用启用/禁用偏好（SQLite > openclaw.json > 默认值）
        const sqlitePref = sqlitePrefs.get(skill.slug);
        if (sqlitePref !== undefined) {
          skill.enabled = sqlitePref;
        } else {
          const config = skillConfigs[skill.slug];
          if (config && config.enabled !== undefined) {
            skill.enabled = config.enabled;
          }
        }
      } else {
        // info 继承开关关闭：强制禁用，不进 system prompt
        skill.enabled = false;
      }

      mergedMap.set(skill.slug, skill);
      bundledLoaded += 1;
    }

    if (bundledLoaded > 0) {
      aiLogger.info(
        `[skillLoader] 从内置目录加载 ${bundledLoaded} 个 Skills` +
          (inheritOpenclaw ? '' : '（继承开关已关闭，全部禁用）'),
      );
    }
  } else {
    aiLogger.info(
      '[skillLoader] OpenClaw 内置 Skills 目录不存在，跳过内置源扫描',
    );
  }

  const skills = Array.from(mergedMap.values());

  aiLogger.info(
    `[skillLoader] 成功加载 ${skills.length} 个 Skills（` +
      `${skills.filter((s) => s.enabled).length} 个启用）`,
  );

  return skills;
}

// info 获取已启用的 Skills 列表
export async function getEnabledSkills(): Promise<OpenClawSkill[]> {
  const skills = await loadOpenClawSkills();
  return skills.filter((s) => s.enabled);
}

// info 将启用的 Skills 的 systemPromptFragment 拼接为统一的系统提示词片段
// info 接受 Skills 数组参数（由调用方自行获取），保持同步函数
export function buildSkillsPromptFragment(skills: OpenClawSkill[]): string {
  const enabledSkills = skills.filter((s) => s.enabled);

  if (enabledSkills.length === 0) {
    return '';
  }

  const fragments = enabledSkills
    .filter((s) => s.systemPromptFragment.length > 0)
    .map(
      (s) => `<!-- SKILL: ${s.name} (${s.slug}) -->\n${s.systemPromptFragment}`,
    );

  if (fragments.length === 0) {
    return '';
  }

  return `\n\n【可用技能】\n${fragments.join('\n\n---\n\n')}`;
}
