/**
 * 技能文件扫描与分类
 *
 * 递归扫描技能目录，过滤噪声目录（node_modules、__pycache__、.venv 等），
 * 将文件分为"文档/脚本/钩子/资源/其他"五类，供技能详情页使用。
 */
import { listDir } from './api-client';
import {
  basenameOf,
  classifyFileExt,
  extnameOf,
  getMimeTypeForExt,
  type FileContentType,
} from './generated-files';

/** 技能文件分类类型 */
export type SkillFileCategory = 'doc' | 'script' | 'hook' | 'asset' | 'other';

/** 单个技能文件信息 */
export interface SkillFile {
  /* 文件完整路径 */
  filePath: string;
  /* 相对于技能根目录的路径 */
  relativePath: string;
  /* 文件名（含扩展名） */
  fileName: string;
  /* 扩展名（含点号） */
  ext: string;
  /* MIME 类型 */
  mimeType: string;
  /* 文件内容类型 */
  contentType: FileContentType;
  /* 技能文件分类 */
  category: SkillFileCategory;
  /* 文件大小（字节） */
  size: number;
}

/** 按分类分组的技能文件集合 */
export interface SkillFileGroups {
  /* 文档类文件 */
  docs: SkillFile[];
  /* 脚本类文件 */
  scripts: SkillFile[];
  /* 钩子类文件 */
  hooks: SkillFile[];
  /* 资源类文件 */
  assets: SkillFile[];
  /* 其他类文件 */
  others: SkillFile[];
}

/** 空的技能文件分组 */
export const EMPTY_SKILL_GROUPS: SkillFileGroups = {
  docs: [],
  scripts: [],
  hooks: [],
  assets: [],
  others: [],
};

/** 扫描时需要跳过的目录名集合 */
const SCAN_BLACKLIST = new Set([
  'node_modules',
  '.venv',
  '__pycache__',
  '.git',
  'dist',
  'build',
  '.next',
  '.turbo',
  '.cache',
]);

/** 脚本文件扩展名集合 */
const SCRIPT_EXTS = new Set([
  '.py', '.js', '.ts', '.mjs', '.cjs', '.sh', '.bash', '.zsh', '.ps1',
  '.rb', '.go', '.rs', '.java', '.kt', '.swift',
  '.tsx', '.jsx', '.lua', '.r',
]);

/** 资源文件扩展名集合 */
const ASSET_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.bmp', '.ico',
  '.mp3', '.wav', '.ogg', '.flac', '.m4a',
  '.mp4', '.webm', '.mov',
  '.ttf', '.otf', '.woff', '.woff2',
  '.pdf', '.zip', '.tar', '.gz',
]);

/** 文档文件名提示词（文件名以此开头视为文档） */
const DOC_NAME_HINTS = ['readme', 'changelog', 'license', 'contributing', 'authors'];

/** 资源路径提示词（路径中包含这些片段视为资源） */
const ASSET_PATH_HINTS = ['/assets/', '/references/', '/templates/', '/static/', '/public/'];

/** 最大递归扫描深度 */
const MAX_SCAN_DEPTH = 3;

/** 最大扫描文件数量 */
const MAX_SCAN_FILES = 400;

/**
 * 根据相对路径、文件名和扩展名判断文件的分类
 * 优先级：hooks > scripts > assets > doc > script > asset > other
 */
function categorizeSkillFile(relativePath: string, fileName: string, ext: string): SkillFileCategory {
  const lowerExt = ext.toLowerCase();
  const lowerName = fileName.toLowerCase();
  const lowerRel = relativePath.replace(/\\/g, '/').toLowerCase();
  const lowerRelWithSlash = `/${lowerRel}`;

  /* hooks 目录下的文件归类为钩子 */
  if (lowerRel.startsWith('hooks/') || lowerRelWithSlash.includes('/hooks/')) {
    return 'hook';
  }

  /* scripts 目录下的文件归类为脚本 */
  if (lowerRel.startsWith('scripts/') || lowerRelWithSlash.includes('/scripts/')) {
    return 'script';
  }

  /* 路径中包含资源提示词则归类为资源 */
  if (ASSET_PATH_HINTS.some((hint) => lowerRelWithSlash.includes(hint))) {
    return 'asset';
  }

  /* 文档扩展名归类为文档 */
  if (lowerExt === '.md' || lowerExt === '.markdown' || lowerExt === '.rst' || lowerExt === '.txt') {
    return 'doc';
  }

  /* 文档类文件名提示词归类为文档 */
  if (DOC_NAME_HINTS.some((hint) => lowerName.startsWith(hint))) {
    return 'doc';
  }

  /* 脚本扩展名归类为脚本 */
  if (SCRIPT_EXTS.has(lowerExt)) {
    return 'script';
  }

  /* 资源扩展名归类为资源 */
  if (ASSET_EXTS.has(lowerExt)) {
    return 'asset';
  }

  return 'other';
}

/** 根据文件路径和大小构建 SkillFile 对象 */
function buildSkillFile(absPath: string, relPath: string, size: number): SkillFile {
  const fileName = basenameOf(absPath);
  const ext = extnameOf(absPath);
  return {
    filePath: absPath,
    relativePath: relPath,
    fileName,
    ext,
    mimeType: getMimeTypeForExt(ext),
    contentType: classifyFileExt(ext),
    category: categorizeSkillFile(relPath, fileName, ext),
    size,
  };
}

/** 根据技能根目录计算文件的相对路径 */
function relPathFromBase(absPath: string, baseDir: string): string {
  const baseNorm = baseDir.replace(/\\/g, '/').replace(/\/+$/, '');
  const norm = absPath.replace(/\\/g, '/');
  if (norm === baseNorm) return '';
  if (norm.startsWith(baseNorm + '/')) {
    return norm.slice(baseNorm.length + 1);
  }
  return norm;
}

/**
 * 扫描技能根目录，返回按分类分组的文件列表
 * 递归深度限制为 MAX_SCAN_DEPTH，文件总数限制为 MAX_SCAN_FILES，
 * 自动跳过噪声目录和隐藏文件
 */
export async function loadSkillFiles(baseDir: string): Promise<SkillFileGroups> {
  if (!baseDir) return EMPTY_SKILL_GROUPS;

  const groups: SkillFileGroups = {
    docs: [],
    scripts: [],
    hooks: [],
    assets: [],
    others: [],
  };

  const files: SkillFile[] = [];

  /** 递归遍历目录 */
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > MAX_SCAN_DEPTH) return;
    if (files.length >= MAX_SCAN_FILES) return;
    const result = await listDir(dir);
    if (!result.ok || !result.entries) return;

    for (const entry of result.entries) {
      if (files.length >= MAX_SCAN_FILES) break;
      if (entry.isDir) {
        if (SCAN_BLACKLIST.has(entry.name)) continue;
        if (entry.name.startsWith('.')) continue;
        await walk(entry.path, depth + 1);
      } else {
        if (entry.name.startsWith('.')) continue;
        const rel = relPathFromBase(entry.path, baseDir);
        files.push(buildSkillFile(entry.path, rel, entry.size));
      }
    }
  };

  try {
    await walk(baseDir, 1);
  } catch {
    return groups;
  }

  /* 按分类将文件分配到对应分组 */
  for (const file of files) {
    switch (file.category) {
      case 'doc':
        groups.docs.push(file);
        break;
      case 'script':
        groups.scripts.push(file);
        break;
      case 'hook':
        groups.hooks.push(file);
        break;
      case 'asset':
        groups.assets.push(file);
        break;
      default:
        groups.others.push(file);
    }
  }

  /* 排序：文档组中 SKILL.md 置顶，其余按路径字母排序 */
  const skillMdSort = (a: SkillFile, b: SkillFile): number => {
    const aIsSkill = a.fileName.toLowerCase() === 'skill.md';
    const bIsSkill = b.fileName.toLowerCase() === 'skill.md';
    if (aIsSkill !== bIsSkill) return aIsSkill ? -1 : 1;
    return a.relativePath.localeCompare(b.relativePath);
  };
  const alphaSort = (a: SkillFile, b: SkillFile): number =>
    a.relativePath.localeCompare(b.relativePath);

  groups.docs.sort(skillMdSort);
  groups.scripts.sort(alphaSort);
  groups.hooks.sort(alphaSort);
  groups.assets.sort(alphaSort);
  groups.others.sort(alphaSort);

  return groups;
}

/** 判断技能文件分组是否为空 */
export function isSkillFileGroupsEmpty(groups: SkillFileGroups): boolean {
  return groups.docs.length === 0 &&
    groups.scripts.length === 0 &&
    groups.hooks.length === 0 &&
    groups.assets.length === 0 &&
    groups.others.length === 0;
}
