/**
 * installedSkills — 项目已安装技能装载器（skill:// 数据源与技能生命周期的项目落地面）。
 *
 * 双源合并：~/.openclaw/skills/（用户，YuanX 预装 + 用户自装）优先，
 * <openclaw>/skills/（内置）次之；按 slug 去重，用户目录已存在不被内置版本覆盖。
 * 启用状态优先级链：SQLite（UI 偏好）> openclaw.json（skills.entries）> 默认启用；
 * inheritOpenclaw=false 时内置技能强制禁用。
 * 来源标记：.yuanx-preinstalled.json 标记目录 → managed（预装）；内置目录 → bundled；
 * 其余用户目录 → installed。frontmatter inline_body 解析为 inlineBody 扩展。
 */
import * as fs from 'node:fs';
import * as nodeFs from 'node:fs/promises';
import * as nodePath from 'node:path';
import { getAllSkillConfigs } from '../../openclaw/utils/skill-config';
import { getOpenClawResolvedDir } from '../../openclaw/utils/paths';
import { SkillManagerStore } from '../../nodeServer/store/ai/skillManager';
import { aiLogger } from '../../logger';
import type { OpenClawSkill } from '../core/types';
import { parseScannedSkill } from './skillScan';

/** 用户 Skills 目录路径（优先级最高，包含 YuanX 预装 + 用户自装） */
const SKILLS_DIR = nodePath.join(
  process.env.HOME || process.env.USERPROFILE || '~',
  '.openclaw',
  'skills',
);

/** 内置 Skills 目录路径（仅白名单中的 skill 会被加载） */
function getBundledSkillsDir(): string {
  return nodePath.join(getOpenClawResolvedDir(), 'skills');
}

/** 计算字符串的简单校验和（非加密用途，仅用于变更检测） */
function computeChecksum(content: string): string {
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    const char = content.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

/** 扫描单个技能目录的 SKILL.md 并转换为 OpenClawSkill 形状 */
async function loadSkillFromDir(
  dirPath: string,
  defaultSource: OpenClawSkill['source'],
): Promise<OpenClawSkill | null> {
  const skillMdPath = nodePath.join(dirPath, 'SKILL.md');
  let content: string;
  try {
    content = await nodeFs.readFile(skillMdPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    aiLogger.warn(`[installedSkills] SKILL.md 读取失败: ${skillMdPath} - ${String(error)}`);
    return null;
  }
  // info 已持有 SKILL.md 原文：直接解析当前技能，避免再次递归扫描技能目录
  const scanned = parseScannedSkill({
    content,
    skillPath: skillMdPath,
    providerId: defaultSource === 'bundled' ? 'bundled' : 'openclaw',
    level: defaultSource === 'bundled' ? 'project' : 'user',
  });
  // info 目录根扫描按 includeSelf 收录本目录 SKILL.md；无条目视为无有效技能
  if (!scanned) {
    return null;
  }
  const meta = scanned.frontmatter;
  const slug = nodePath.basename(dirPath);
  // info 来源：内置目录固定 bundled；用户目录按 yuanx-preinstalled 标记推导 managed
  let source = defaultSource;
  if (defaultSource !== 'bundled' && fs.existsSync(nodePath.join(dirPath, '.yuanx-preinstalled.json'))) {
    source = 'managed';
  }
  return {
    slug,
    name: scanned.name,
    description: typeof meta.description === 'string' ? meta.description : '',
    systemPromptFragment: scanned.content.trim(),
    enabled: true,
    source,
    checksum: computeChecksum(content),
    // info 技能基目录：skill:// 协议寻址（正文与子资源按需读取）依赖
    skillDir: dirPath,
    // info 触发时全文注入正文（frontmatter inline_body: true）
    ...(meta.inline_body === 'true' ? { inlineBody: true } : {}),
  };
}

/** 应用启用偏好链：SQLite > openclaw.json > 默认值 */
function applyPreferenceChain(skill: OpenClawSkill, prefs: Map<string, boolean>, configs: Record<string, { enabled?: boolean }>): void {
  const pref = prefs.get(skill.slug);
  if (pref !== undefined) {
    skill.enabled = pref;
    return;
  }
  const config = configs[skill.slug];
  if (config && config.enabled !== undefined) {
    skill.enabled = config.enabled;
  }
}

/** 读取技能偏好（SQLite 全量；失败返回空表并告警） */
async function readSqlitePrefs(): Promise<Map<string, boolean>> {
  try {
    const allPrefs = await SkillManagerStore.getAllPreferences();
    return new Map(allPrefs.map((p) => [p.slug, p.enabled]));
  } catch {
    aiLogger.warn('[installedSkills] 无法读取 SQLite Skill 偏好，使用默认值');
    return new Map();
  }
}

/** 读取 openclaw.json 技能配置（失败返回空表并告警） */
async function readSkillConfigs(): Promise<Record<string, { enabled?: boolean }>> {
  try {
    return await getAllSkillConfigs();
  } catch {
    aiLogger.warn('[installedSkills] 无法读取 openclaw.json Skills 配置，使用默认值');
    return {};
  }
}

/**
 * 装载项目已安装技能列表（多源合并）。
 * 源 1（优先级高）：~/.openclaw/skills/（YuanX 预装 + 用户自装）；
 * 源 2：内置目录（始终装载供管理面板分区，inheritOpenclaw=false 时强制禁用）。
 * @returns 合并去重后的技能列表
 */
export async function loadInstalledSkills(): Promise<OpenClawSkill[]> {
  // info openclaw.json 配置与 SQLite 偏好（UI 开关优先级最高）
  const configs = await readSkillConfigs();
  const sqlitePrefs = await readSqlitePrefs();

  // info 读取 UI 继承开关：true 时内置技能按偏好链装载，false 时强制禁用
  let inheritOpenclaw = true;
  try {
    inheritOpenclaw = await SkillManagerStore.getInherit();
  } catch {
    aiLogger.warn('[installedSkills] 无法读取继承开关，使用默认值 true');
  }

  // info 按 slug 去重的合并表：用户目录优先级高于内置目录
  const mergedMap = new Map<string, OpenClawSkill>();

  // info 源 1：扫描用户目录（读目录失败抛运行时错误，调用方感知装载失败）
  if (fs.existsSync(SKILLS_DIR)) {
    let userEntries: fs.Dirent[];
    try {
      userEntries = fs.readdirSync(SKILLS_DIR, { withFileTypes: true });
    } catch (error) {
      throw new Error(`无法读取 Skills 目录: ${SKILLS_DIR} - ${String(error)}`);
    }
    const loaded = await Promise.all(
      userEntries.map(async (entry) => {
        if (!entry.isDirectory()) return null;
        const skill = await loadSkillFromDir(nodePath.join(SKILLS_DIR, entry.name), 'installed');
        if (!skill) return null;
        applyPreferenceChain(skill, sqlitePrefs, configs);
        return skill;
      }),
    );
    for (const skill of loaded) {
      if (skill) mergedMap.set(skill.slug, skill);
    }
  } else {
    aiLogger.info('[installedSkills] 用户 Skills 目录不存在，跳过用户源扫描');
  }

  // info 源 2：内置目录（用户目录已存在的 slug 不覆盖；继承开关关闭时强制禁用）
  const bundledDir = getBundledSkillsDir();
  if (fs.existsSync(bundledDir)) {
    let bundledEntries: fs.Dirent[];
    try {
      bundledEntries = fs.readdirSync(bundledDir, { withFileTypes: true });
    } catch (error) {
      aiLogger.warn(`[installedSkills] 无法读取内置 Skills 目录: ${bundledDir} - ${String(error)}`);
      bundledEntries = [];
    }
    const loaded = await Promise.all(
      bundledEntries.map(async (entry) => {
        if (!entry.isDirectory()) return null;
        const slug = entry.name;
        if (mergedMap.has(slug)) return null;
        const skill = await loadSkillFromDir(nodePath.join(bundledDir, slug), 'bundled');
        if (!skill) return null;
        if (inheritOpenclaw) {
          applyPreferenceChain(skill, sqlitePrefs, configs);
        } else {
          skill.enabled = false;
        }
        return { slug, skill };
      }),
    );
    for (const item of loaded) {
      if (item) mergedMap.set(item.slug, item.skill);
    }
  } else {
    aiLogger.info('[installedSkills] 内置 Skills 目录不存在，跳过内置源扫描');
  }

  const skills = Array.from(mergedMap.values());
  aiLogger.info(
    `[installedSkills] 成功加载 ${skills.length} 个 Skills（${skills.filter((s) => s.enabled).length} 个启用）`,
  );
  return skills;
}

/**
 * 装载已启用的项目技能列表（消费者基线）。
 * @returns enabled 过滤后的技能列表
 */
export async function loadEnabledInstalledSkills(): Promise<OpenClawSkill[]> {
  const skills = await loadInstalledSkills();
  return skills.filter((s) => s.enabled);
}
