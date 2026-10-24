/**
 * 生态扫描内核：文件系统来源（技能/命令/代理）扫描与去重。
 *
 * 口径：
 * - 只读扫描，不修改磁盘；
 * - 技能目录识别 `SKILL.md`（大小写不敏感），命令与代理识别一级 `.md` 文件；
 * - 同名同类型按来源优先级去重（项目 > 用户 > 插件 > 内置），被覆盖项全部保留记录。
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  dedupeDiscoveredItems,
  type DiscoveredItem,
  type EcosystemItemKind,
  type EcosystemSource,
} from '../plugins/ecosystemDiscoveryCore';

/** 生态条目（附带面板展示字段） */
export interface EcosystemItem extends DiscoveredItem {
  /** 描述（frontmatter 或来源合成） */
  description?: string;
}

/** 扫描来源入参 */
export interface EcosystemScanSource {
  /** 来源层级 */
  source: EcosystemSource;
  /** 技能根目录（子目录内 SKILL.md） */
  skillsRoot?: string;
  /** 命令根目录（一级 .md） */
  commandsRoot?: string;
  /** 代理根目录（一级 .md） */
  agentsRoot?: string;
}

/** 扫描结论 */
export interface EcosystemScanResult {
  /** 去重后条目 */
  items: EcosystemItem[];
  /** 覆盖记录 */
  duplicates: Array<{
    kind: EcosystemItemKind;
    name: string;
    kept: DiscoveredItem;
    dropped: DiscoveredItem[];
  }>;
  /** 扫描错误 */
  errors: string[];
}

/** 技能文件名候选 */
const SKILL_FILE_NAMES = ['SKILL.md', 'skill.md', 'Skill.md'];

/**
 * 扫描全部来源并去重
 *
 * @param sources 来源目录集合
 * @returns 去重后的条目与覆盖记录
 */
export function scanEcosystem(sources: readonly EcosystemScanSource[]): EcosystemScanResult {
  const items: EcosystemItem[] = [];
  const errors: string[] = [];
  for (const source of sources) {
    if (source.skillsRoot) {
      items.push(...scanSkillDirs(source.skillsRoot, source.source, errors));
    }
    if (source.commandsRoot) {
      items.push(...scanMarkdownFiles(source.commandsRoot, source.source, 'command'));
    }
    if (source.agentsRoot) {
      items.push(...scanMarkdownFiles(source.agentsRoot, source.source, 'agent'));
    }
  }
  const deduped = dedupeEcosystemItems(items);
  return { items: deduped.items, duplicates: deduped.duplicates, errors };
}

/**
 * 同类型同名去重（保留来源优先级最高者，被覆盖项全部记录）
 *
 * @param items 全部条目
 * @returns 去重后的条目与覆盖记录
 */
export function dedupeEcosystemItems(items: readonly EcosystemItem[]): {
  items: EcosystemItem[];
  duplicates: EcosystemScanResult['duplicates'];
} {
  const deduped = dedupeDiscoveredItems(items);
  return { items: deduped.items as EcosystemItem[], duplicates: deduped.duplicates };
}

/**
 * 扫描技能目录（目录自身与一级子目录）
 *
 * @param root 技能根目录
 * @param source 来源层级
 * @param errors 错误收集器
 * @returns 技能条目
 */
function scanSkillDirs(root: string, source: EcosystemSource, errors: string[]): EcosystemItem[] {
  const out: EcosystemItem[] = [];
  for (const dir of listDirectories(root, errors)) {
    const skillFile = findSkillFile(dir);
    if (!skillFile) {
      continue;
    }
    const meta = readFrontmatter(skillFile);
    const name = meta.name?.trim() || path.basename(dir);
    out.push({
      kind: 'skill',
      name,
      source,
      path: dir,
      ...(meta.version ? { version: meta.version } : {}),
      ...(meta.description ? { description: meta.description } : {}),
    });
  }
  return out;
}

/**
 * 扫描一级 markdown 文件（命令/代理）
 *
 * @param root 根目录
 * @param source 来源层级
 * @param kind 条目类型
 * @returns 条目列表
 */
function scanMarkdownFiles(
  root: string,
  source: EcosystemSource,
  kind: EcosystemItemKind,
): EcosystemItem[] {
  const out: EcosystemItem[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (!entry.isFile() || !/\.md$/i.test(entry.name)) {
      continue;
    }
    const filePath = path.join(root, entry.name);
    const meta = readFrontmatter(filePath);
    const name = meta.name?.trim() || entry.name.replace(/\.md$/i, '');
    out.push({
      kind,
      name,
      source,
      path: filePath,
      ...(meta.description ? { description: meta.description } : {}),
    });
  }
  return out;
}

/**
 * 列出根目录下的一级子目录
 *
 * @param root 根目录
 * @param errors 错误收集器
 * @returns 子目录绝对路径
 */
function listDirectories(root: string, errors: string[]): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) {
      continue;
    }
    out.push(path.join(root, entry.name));
  }
  if (out.length === 0 && entries.length > 0) {
    errors.push(`技能目录无有效子目录：${root}`);
  }
  return out;
}

/**
 * 查找技能目录中的 SKILL.md
 *
 * @param dir 技能目录
 * @returns 技能文件绝对路径；缺失返回 null
 */
function findSkillFile(dir: string): string | null {
  for (const name of SKILL_FILE_NAMES) {
    const candidate = path.join(dir, name);
    try {
      if (fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // info 候选不存在时继续尝试下一个命名
    }
  }
  return null;
}

/** frontmatter 字段（仅取展示需要的字符串字段） */
interface FrontmatterMeta {
  /** 名称 */
  name?: string;
  /** 描述 */
  description?: string;
  /** 版本 */
  version?: string;
}

/**
 * 读取 markdown frontmatter 的展示字段
 *
 * @param filePath 文件路径
 * @returns 展示字段（缺失/无 frontmatter 返回空对象）
 */
function readFrontmatter(filePath: string): FrontmatterMeta {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return {};
  }
  if (!raw.startsWith('---')) {
    return {};
  }
  const endIndex = raw.indexOf('\n---', 3);
  if (endIndex === -1) {
    return {};
  }
  const block = raw.slice(3, endIndex);
  const meta: FrontmatterMeta = {};
  for (const line of block.split('\n')) {
    const match = /^(name|description|version)\s*:\s*(.*)$/.exec(line.trim());
    if (!match) {
      continue;
    }
    const value = match[2].trim().replace(/^["']|["']$/g, '');
    if (!value) {
      continue;
    }
    if (match[1] === 'name') {
      meta.name = value;
    } else if (match[1] === 'description') {
      meta.description = value;
    } else {
      meta.version = value;
    }
  }
  return meta;
}
