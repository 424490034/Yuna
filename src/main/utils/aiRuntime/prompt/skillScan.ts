/**
 * 技能目录扫描：单目录发现一阶子目录的 SKILL.md，产出规范扫描条目。
 * 解析经项目 frontmatter 原语（宽松单行值 + 块标量），enabled=false 跳过。
 */
import * as fs from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import * as path from 'node:path';
import { parseMarkdownFrontmatter } from '../ide/chat/markdownFrontmatterCore';
import type { SourceMeta } from './ruleTypes';

/** 目录扫描出的技能条目（碰撞解决前的规范形状） */
export interface ScannedSkill {
  /** 最终名（frontmatter name 缺省回退目录名；含路径分隔符的裸名拒收） */
  name: string;
  /** SKILL.md 绝对路径 */
  path: string;
  /** 正文（frontmatter 剥离后） */
  content: string;
  /** frontmatter 元数据（键小写、值字符串） */
  frontmatter: Record<string, string>;
  /** 来源层级 */
  level: 'user' | 'project';
  /** 来源元数据 */
  _source: SourceMeta;
}

/** 目录扫描选项 */
export interface ScanSkillsFromDirOptions {
  /** 扫描目录 */
  dir: string;
  /** 来源 provider 标识 */
  providerId: string;
  /** 来源层级 */
  level: 'user' | 'project';
  /** true 时缺 description 的技能跳过 */
  requireDescription?: boolean;
  /** true 时目录根级 SKILL.md 也作为单技能收录（插件 manifest 约定形态） */
  includeSelf?: boolean;
  /** 插件根来源标识（透传 _source.origin，供 user 级门控判定） */
  origin?: string;
  /** 提供方插件名（透传 _source.pluginName，供命名空间推导） */
  pluginName?: string;
}

/** 目录扫描结果（items 确定性排序） */
export interface ScanResult {
  /** 扫描到的技能条目 */
  items: ScannedSkill[];
  /** 扫描警告（目录不可读 / 文件读取失败） */
  warnings: string[];
}

/**
 * 技能清单稳定排序：名称大小写不敏感 → 精确名 → 路径。
 * @param aName 左名称
 * @param aPath 左路径
 * @param bName 右名称
 * @param bPath 右路径
 */
export function compareSkillOrder(aName: string, aPath: string, bName: string, bPath: string): number {
  const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  const lowerCompare = cmp(aName.toLowerCase(), bName.toLowerCase());
  if (lowerCompare !== 0) return lowerCompare;
  const nameCompare = cmp(aName, bName);
  if (nameCompare !== 0) return nameCompare;
  return cmp(aPath, bPath);
}

/** 构造来源元数据 */
function createSourceMeta(options: ScanSkillsFromDirOptions, skillPath: string): SourceMeta {
  return {
    provider: options.providerId,
    path: skillPath,
    ...(options.level ? { level: options.level } : {}),
    ...(options.origin !== undefined ? { origin: options.origin } : {}),
    ...(options.pluginName !== undefined ? { pluginName: options.pluginName } : {}),
  };
}

/**
 * 扫描单目录技能：
 * 遍历一阶子目录（点开头跳过；目录与 symlink 收录），读 `<子目录>/SKILL.md`；
 * includeSelf 开启时根级 SKILL.md 额外收录。frontmatter enabled=false 跳过；
 * requireDescription 开启时缺描述跳过；裸名含路径分隔符拒收并出警告。
 * 文件读取互不阻塞，装载后按 compareSkillOrder 排序保证确定性。
 * @param options 扫描选项
 */
export async function scanSkillsFromDir(options: ScanSkillsFromDirOptions): Promise<ScanResult> {
  const items: ScannedSkill[] = [];
  const warnings: string[] = [];
  const { dir, level, providerId, requireDescription = false } = options;

  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true, encoding: 'utf8' });
  } catch (error) {
    // info 目录缺失不算错误（未安装来源根），其余读取失败出警告
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      warnings.push(`Failed to read skills directory: ${dir} (${String(error)})`);
    }
    return { items, warnings };
  }

  /** 装载单个 SKILL.md（解析失败出警告不中断兄弟条目） */
  const loadSkill = async (skillPath: string): Promise<void> => {
    try {
      const content = await fs.readFile(skillPath, 'utf8');
      if (!content) return;
      const { meta, body } = parseMarkdownFrontmatter(content);
      if (meta.enabled === 'false') {
        return;
      }
      if (requireDescription && !meta.description) {
        return;
      }
      const skillDirName = path.basename(path.dirname(skillPath));
      const rawName = meta.name;
      const name = typeof rawName === 'string' ? rawName.trim() || skillDirName : skillDirName;
      // info `/` 保留给碰撞命名空间与 skill:// 路径解析：裸名不得侵占
      if (/[\\/]/.test(name)) {
        warnings.push(`Skill name "${name}" contains a path separator, skipping: ${skillPath}`);
        return;
      }
      items.push({
        name,
        path: skillPath,
        content: body,
        frontmatter: meta,
        level,
        _source: createSourceMeta(options, skillPath),
      });
    } catch {
      warnings.push(`Failed to read skill file: ${skillPath}`);
    }
  };

  const work: Promise<void>[] = [];
  if (options.includeSelf) {
    const selfSkillPath = path.join(dir, 'SKILL.md');
    try {
      await fs.access(selfSkillPath);
      work.push(loadSkill(selfSkillPath));
    } catch {
      // info 根级无 SKILL.md：includeSelf 下静默跳过
    }
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const skillPath = path.join(dir, entry.name, 'SKILL.md');
    try {
      await fs.access(skillPath);
      work.push(loadSkill(skillPath));
    } catch {
      // info 子目录无 SKILL.md：静默跳过
    }
  }
  await Promise.all(work);

  // info 异步读取完成序不确定：装载后统一排序保证确定性
  items.sort((a, b) => compareSkillOrder(a.name, a.path, b.name, b.path));
  return { items, warnings };
}
