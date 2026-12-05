// info 系统技能发现模块
// info 从多个系统来源发现可用技能：
// info   1. 应用内置技能（bundled with OpenClaw）
// info   2. 用户已安装技能（~/.openclaw/skills/）
// info   3. ClawHub 注册表技能（在线查询）
// info   4. 系统预设技能（硬编码的默认技能集合）

import * as fs from 'node:fs';
import * as path from 'node:path';
import { getOpenClawResolvedDir } from '../../openclaw/utils/paths';
import { parseSkillMdFile } from './SkillMetadataParser';
import type { SkillMetadata } from './SkillMetadataParser';
import { planSkillDirCaseScan, summarizeSkillDirCaseConflicts } from './skillDirCaseScan';
import { aiLogger } from '../../logger';

const logger = aiLogger;

// info 系统技能来源类型
export type SystemSkillSourceType = 'bundled' | 'installed' | 'registry' | 'preset';

// info 系统技能条目
export interface SystemSkillEntry {
  // info 唯一标识（slug）
  slug: string;
  // info 技能名称
  name: string;
  // info 技能描述
  description: string;
  // info 来源类型
  sourceType: SystemSkillSourceType;
  // info 来源描述（如 OpenClaw v2.0 bundled）
  sourceLabel: string;
  // info 技能目录绝对路径
  directory: string;
  // info 作者
  author?: string;
  // info 版本
  version?: string;
  // info 标签
  tags: string[];
  // info 是否已启用（默认 true）
  enabled: boolean;
  // info 是否为系统内置（不可删除）
  isBuiltin: boolean;
}

// info 系统技能发现结果
export interface SystemSkillDiscoveryResult {
  // info 发现的技能列表
  skills: SystemSkillEntry[];
  // info 发现时间戳
  discoveredAt: number;
  // info 各来源统计
  summary: {
    bundled: number;
    installed: number;
    registry: number;
    preset: number;
    total: number;
  };
}

// info ============ 内置技能目录解析 ============

// info OpenClaw 内置技能目录
function getBundledSkillsDir(): string {
  return path.join(getOpenClawResolvedDir(), 'skills');
}

// info 用户技能目录
const USER_SKILLS_DIR = path.join(
  process.env.HOME || process.env.USERPROFILE || '~',
  '.openclaw',
  'skills',
);

// info 扫描目录中的技能
// info 每个子目录应包含 SKILL.md 文件
function scanSkillsDirectory(
  dir: string,
  sourceType: SystemSkillSourceType,
  sourceLabel: string,
  isBuiltin: boolean,
): SystemSkillEntry[] {
  const entries: SystemSkillEntry[] = [];

  if (!fs.existsSync(dir)) {
    return entries;
  }

  try {
    const dirEntries = fs.readdirSync(dir, { withFileTypes: true });
    // info 平台感知解析大小写冲突：不敏感平台保留首个并跳过其余，敏感平台保留全部
    const scan = planSkillDirCaseScan(
      dirEntries
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name),
    );
    if (scan.conflicts.length > 0) {
      logger.warn('[systemSkillSources] 技能目录存在大小写冲突，保留首个并跳过其余', {
        dir,
        sourceType,
        conflicts: summarizeSkillDirCaseConflicts(scan),
      });
    }
    const skippedNames = new Set(scan.conflicts.flatMap((group) => group.skipped));
    for (const entry of dirEntries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) {
        continue;
      }
      if (skippedNames.has(entry.name)) {
        continue;
      }

      const skillDir = path.join(dir, entry.name);
      const metadata = loadSkillMetadata(skillDir);

      if (metadata) {
        entries.push({
          slug: entry.name,
          name: metadata.name,
          description: metadata.description,
          sourceType,
          sourceLabel,
          directory: skillDir,
          author: metadata.author,
          version: metadata.version,
          tags: metadata.tags,
          enabled: true,
          isBuiltin,
        });
      } else {
        // info 无 SKILL.md 的目录也作为条目记录（降级模式）
        entries.push({
          slug: entry.name,
          name: entry.name,
          description: '',
          sourceType,
          sourceLabel,
          directory: skillDir,
          enabled: true,
          isBuiltin,
          tags: [],
        });
      }
    }
  } catch (error) {
    logger.error('[systemSkillSources] 扫描技能目录失败', {
      dir,
      sourceType,
      error,
    });
  }

  return entries;
}

// info 加载技能目录中的 SKILL.md 元数据
function loadSkillMetadata(skillDir: string): SkillMetadata | null {
  const skillMdCandidates = ['SKILL.md', 'skill.md', 'Skill.md'];
  for (const name of skillMdCandidates) {
    const filePath = path.join(skillDir, name);
    if (fs.existsSync(filePath)) {
      try {
        return parseSkillMdFile(filePath);
      } catch (error) {
        logger.warn('[systemSkillSources] 解析 SKILL.md 失败', {
          skillDir,
          error,
        });
        return null;
      }
    }
  }
  return null;
}

// info ============ 系统预设技能 ============

// info 系统预设技能定义
// info 这些技能是应用内置的、不可删除的默认技能
const SYSTEM_PRESET_SKILLS: Array<Omit<SystemSkillEntry, 'directory' | 'sourceType' | 'sourceLabel' | 'isBuiltin'>> = [
  {
    slug: 'default-plan',
    name: 'Plan 模式默认技能',
    description: 'Plan 模式的基础技能，提供项目分析、任务分解、计划生成等能力',
    author: 'OpenClaw',
    version: '1.0.0',
    tags: ['plan', 'default'],
    enabled: true,
  },
  {
    slug: 'default-code',
    name: 'Code 模式默认技能',
    description: 'Code 模式的基础技能，提供代码生成、重构、调试等能力',
    author: 'OpenClaw',
    version: '1.0.0',
    tags: ['code', 'default'],
    enabled: true,
  },
  {
    slug: 'default-architect',
    name: 'Architect 模式默认技能',
    description: 'Architect 模式的基础技能，提供架构设计、技术选型、方案评审等能力',
    author: 'OpenClaw',
    version: '1.0.0',
    tags: ['architect', 'default'],
    enabled: true,
  },
  {
    slug: 'default-ask',
    name: 'Ask 模式默认技能',
    description: 'Ask 模式的基础技能，提供问答、文档查阅、知识检索等能力',
    author: 'OpenClaw',
    version: '1.0.0',
    tags: ['ask', 'default'],
    enabled: true,
  },
  {
    slug: 'knowledge-base',
    name: '知识库技能',
    description: '知识库管理技能，提供知识条目创建、检索、维护等能力',
    author: 'OpenClaw',
    version: '1.0.0',
    tags: ['knowledge', 'tool'],
    enabled: true,
  },
  {
    slug: 'web-search',
    name: '网络搜索技能',
    description: '网络搜索技能，提供搜索引擎调用、结果聚合、摘要生成等能力',
    author: 'OpenClaw',
    version: '1.0.0',
    tags: ['web', 'search', 'tool'],
    enabled: true,
  },
  {
    slug: 'memory-manager',
    name: '记忆管理技能',
    description: '会话记忆管理技能，提供短期/长期记忆的存储、检索、维护等能力',
    author: 'OpenClaw',
    version: '1.0.0',
    tags: ['memory', 'tool'],
    enabled: true,
  },
];

// info ============ 公开 API ============

// info 发现所有系统来源的技能
// info 依次扫描：内置目录 → 用户目录 → 预设列表
// info 返回完整的发现结果和统计摘要
export async function discoverSystemSkills(): Promise<SystemSkillDiscoveryResult> {
  const discoveredAt = Date.now();
  const allSkills: SystemSkillEntry[] = [];

  // info 1. 扫描内置技能目录
  const bundledDir = getBundledSkillsDir();
  const bundledSkills = scanSkillsDirectory(
    bundledDir,
    'bundled',
    'OpenClaw 内置',
    true,
  );
  allSkills.push(...bundledSkills);

  // info 2. 扫描用户已安装技能目录
  const installedSkills = scanSkillsDirectory(
    USER_SKILLS_DIR,
    'installed',
    '用户安装',
    false,
  );
  allSkills.push(...installedSkills);

  // info 3. 添加系统预设技能
  const presetSkillsDir = path.join(getOpenClawResolvedDir(), 'presets', 'skills');
  if (fs.existsSync(presetSkillsDir)) {
    const presetScanned = scanSkillsDirectory(
      presetSkillsDir,
      'preset',
      '系统预设',
      true,
    );
    allSkills.push(...presetScanned);
  }

  // info 4. 补充硬编码的预设技能（仅当预设目录中没有时才添加）
  for (const preset of SYSTEM_PRESET_SKILLS) {
    const exists = allSkills.some((s) => s.slug === preset.slug);
    if (!exists) {
      allSkills.push({
        ...preset,
        directory: path.join(bundledDir, preset.slug),
        sourceType: 'preset',
        sourceLabel: '系统预设',
        isBuiltin: true,
      });
    }
  }

  // info 去重：同名 slug 的 skill，优先级 bundled > preset > installed
  const deduped = new Map<string, SystemSkillEntry>();
  const priority: Record<SystemSkillSourceType, number> = {
    bundled: 0,
    preset: 1,
    installed: 2,
    registry: 3,
  };

  for (const skill of allSkills) {
    const existing = deduped.get(skill.slug);
    if (!existing || (priority[skill.sourceType] < priority[existing.sourceType])) {
      deduped.set(skill.slug, skill);
    }
  }

  const uniqueSkills = Array.from(deduped.values());

  // info 统计
  const summary = {
    bundled: uniqueSkills.filter((s) => s.sourceType === 'bundled').length,
    installed: uniqueSkills.filter((s) => s.sourceType === 'installed').length,
    registry: uniqueSkills.filter((s) => s.sourceType === 'registry').length,
    preset: uniqueSkills.filter((s) => s.sourceType === 'preset').length,
    total: uniqueSkills.length,
  };

  logger.info('[systemSkillSources] 系统技能发现完成', {
    summary,
    discoveredAt,
  });

  return {
    skills: uniqueSkills,
    discoveredAt,
    summary,
  };
}

// info 按 slug 查找系统技能
export async function findSystemSkill(slug: string): Promise<SystemSkillEntry | null> {
  const result = await discoverSystemSkills();
  return result.skills.find((s) => s.slug === slug) ?? null;
}

// info 按来源类型过滤系统技能
export async function findSkillsBySource(
  sourceType: SystemSkillSourceType,
): Promise<SystemSkillEntry[]> {
  const result = await discoverSystemSkills();
  return result.skills.filter((s) => s.sourceType === sourceType);
}

// info 按标签过滤系统技能
export async function findSkillsByTag(tag: string): Promise<SystemSkillEntry[]> {
  const result = await discoverSystemSkills();
  return result.skills.filter((s) => s.tags.includes(tag));
}

// info 获取系统预设技能列表（不扫描文件系统）
/**
 * 取系统预设技能列表（不扫描文件系统）：
 * 仅返回磁盘目录真实存在的预设（目录缺失的占位条目一律不产出，避免生态面板展示不可用技能）。
 * @returns 实际可用的预设技能条目
 */
export function getSystemPresetSkills(): SystemSkillEntry[] {
  const bundledDir = getBundledSkillsDir();
  return SYSTEM_PRESET_SKILLS.filter((preset) => {
    // info 目录不存在的预设不产出（占位技能无 SKILL.md，模型无法读取）
    return fs.existsSync(path.join(bundledDir, preset.slug, 'SKILL.md'));
  }).map((preset) => ({
    ...preset,
    directory: path.join(bundledDir, preset.slug),
    sourceType: 'preset' as SystemSkillSourceType,
    sourceLabel: '系统预设',
    isBuiltin: true,
  }));
}

// info 检查技能是否为系统内置（不可删除）
export function isSystemBuiltinSkill(slug: string): boolean {
  return SYSTEM_PRESET_SKILLS.some((s) => s.slug === slug);
}