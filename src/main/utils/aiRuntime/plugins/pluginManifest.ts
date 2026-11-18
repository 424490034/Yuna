/**
 * pluginManifest — 插件 manifest 类型与入口解析（omp 等价层）
 *
 * 职责：
 *   1. manifest 载体：插件包 package.json 的 omp 字段或 pi 字段（omp 优先，pi 兼容旧命名）
 *   2. feature 选择：enabledFeatures 为 null 时取 default:true 的 feature 集
 *   3. 入口解析：tools/hooks/commands 目录条目仅接受 direct index；
 *      extensions 目录条目按「包内声明 → direct index → 一级子扫描」三级展开
 *   4. 声明文件（.d.ts/.d.mts/.d.cts）永不作为模块装载
 */
import fs from 'node:fs';
import path from 'node:path';

/** 插件 feature 定义（支持选择性安装：可携带独立入口与默认开关） */
export interface PluginFeature {
  /** 人类可读描述 */
  description?: string;
  /** 是否默认启用 */
  default?: boolean;
  /** 该 feature 附加的扩展入口（相对包根） */
  extensions?: string[];
  /** 该 feature 附加的工具入口（相对包根） */
  tools?: string[];
  /** 该 feature 附加的钩子入口（相对包根） */
  hooks?: string[];
  /** 该 feature 附加的命令文件（相对包根） */
  commands?: string[];
}

/** 插件设置 schema 支持的四种类型 */
export type PluginSettingType = 'string' | 'number' | 'boolean' | 'enum';

/** 插件设置 schema 公共字段 */
interface PluginSettingBase {
  /** 设置类型 */
  type: PluginSettingType;
  /** 人类可读描述 */
  description?: string;
  /** 为 true 时 UI 与日志脱敏（凭据类） */
  secret?: boolean;
  /** 环境变量名（值缺省时的回退来源） */
  env?: string;
}

/** 字符串型设置 */
export interface StringSetting extends PluginSettingBase {
  type: 'string';
  default?: string;
}

/** 数值型设置 */
export interface NumberSetting extends PluginSettingBase {
  type: 'number';
  default?: number;
  min?: number;
  max?: number;
  step?: number;
}

/** 布尔型设置 */
export interface BooleanSetting extends PluginSettingBase {
  type: 'boolean';
  default?: boolean;
}

/** 枚举型设置 */
export interface EnumSetting extends PluginSettingBase {
  type: 'enum';
  /** 允许值列表 */
  values: string[];
  default?: string;
}

/** 插件设置 schema 联合类型 */
export type PluginSettingSchema = StringSetting | NumberSetting | BooleanSetting | EnumSetting;

/** 插件 manifest（package.json omp/pi 字段结构，两字段同形） */
export interface PluginManifest {
  /** 插件展示名（缺省用包名） */
  name?: string;
  /** 插件版本（从 package.json.version 拷贝） */
  version: string;
  /** 人类可读描述 */
  description?: string;
  /** 基础工具入口（相对包根，单入口） */
  tools?: string;
  /** 基础钩子入口（相对包根，单入口） */
  hooks?: string;
  /** 扩展入口（相对包根，数组） */
  extensions?: string[];
  /** 命令文件（相对包根，数组） */
  commands?: string[];
  /** feature 定义（选择性安装） */
  features?: Record<string, PluginFeature>;
  /** 插件配置 schema */
  settings?: Record<string, PluginSettingSchema>;
}

/** 已安装插件视图（manifest + 运行态） */
export interface InstalledPlugin {
  /** npm 包名 */
  name: string;
  /** 安装版本 */
  version: string;
  /** 包目录绝对路径 */
  path: string;
  /** 解析后的 manifest */
  manifest: PluginManifest;
  /** 启用 feature 集：null 表示用 manifest default:true 集 */
  enabledFeatures: string[] | null;
  /** 是否启用 */
  enabled: boolean;
}

/** manifest 入口键（聚合查询共用的四键） */
export type PluginManifestEntryKey = 'tools' | 'hooks' | 'commands' | 'extensions';

/** 可装载模块后缀集合 */
const MANIFEST_ENTRY_MODULE_EXTENSIONS = ['.ts', '.js', '.mjs', '.cjs'];

/** 目录条目接受的 index 文件名（按后缀序） */
const MANIFEST_ENTRY_INDEX_NAMES = MANIFEST_ENTRY_MODULE_EXTENSIONS.map((ext) => `index${ext}`);

/** 声明文件正则：.d.ts / .d.mts / .d.cts 永不装载 */
const DECLARATION_FILE_RE = /\.d\.[mc]?ts$/;

/** 判断文件名是否为可装载模块（.ts/.js/.mjs/.cjs 且非声明文件） */
export function isModuleFile(name: string): boolean {
  return MANIFEST_ENTRY_MODULE_EXTENSIONS.includes(path.extname(name)) && !DECLARATION_FILE_RE.test(name);
}

/** 插件包形状（仅取本层关心的字段） */
interface PluginPackageJson {
  name?: unknown;
  version?: unknown;
  omp?: unknown;
  pi?: unknown;
}

/**
 * 从插件包目录构建 manifest：读 package.json 的 omp 字段，缺失回退 pi 字段
 * （两字段同形；旧 pi 命名的包无需迁移即可被识别）。
 * 包缺失、损坏或两字段均缺省返回 null（非插件包不误识别）。
 */
export function buildPluginManifest(pluginDir: string): PluginManifest | null {
  const pkgPath = path.join(pluginDir, 'package.json');
  let pkg: PluginPackageJson | null = null;
  try {
    const raw = fs.readFileSync(pkgPath, 'utf8').replace(/^\uFEFF/, '');
    pkg = JSON.parse(raw) as PluginPackageJson;
  } catch {
    // info 包缺失或损坏按非插件处理
    return null;
  }
  if (!pkg || typeof pkg !== 'object') {
    return null;
  }
  const rawManifest = pkg.omp ?? pkg.pi;
  if (!rawManifest || typeof rawManifest !== 'object' || Array.isArray(rawManifest)) {
    return null;
  }
  const source = rawManifest as Partial<PluginManifest>;
  const version = typeof pkg.version === 'string' ? pkg.version : '';
  // info version 恒从 package.json.version 拷贝，manifest 内同名声明不生效
  const manifest: PluginManifest = {
    ...source,
    version,
  };
  return manifest;
}

/** 声明条目解析结果（entry 为声明原文，resolvedPath 为 null 表示无可用装载文件） */
export interface ManifestEntryResolution {
  entry: string;
  resolvedPath: string | null;
}

/** extensions 目录展开选项（index 名与扫描后缀策略） */
const EXTENSION_DIRECTORY_OPTIONS = {
  indexNames: MANIFEST_ENTRY_INDEX_NAMES,
  isScanFile: isModuleFile,
  sortChildren: true,
};

/** 读取目录内第一个存在的 index 文件（按后缀序探测） */
function findDirectoryIndex(dir: string, indexNames: readonly string[]): string | null {
  for (const name of indexNames) {
    const candidate = path.join(dir, name);
    try {
      if (fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // info 探测失败继续尝试下一后缀
    }
  }
  return null;
}

/** 读取目录内 package.json 的 omp/pi extensions 声明（未声明/损坏返回 null） */
function readDeclaredExtensionEntries(dir: string): string[] | null {
  const pkgPath = path.join(dir, 'package.json');
  let pkg: PluginPackageJson | null = null;
  try {
    const raw = fs.readFileSync(pkgPath, 'utf8').replace(/^\uFEFF/, '');
    pkg = JSON.parse(raw) as PluginPackageJson;
  } catch {
    // info 包缺失或损坏按未声明处理
    return null;
  }
  if (!pkg || typeof pkg !== 'object') {
    return null;
  }
  const manifest = pkg.omp ?? pkg.pi;
  if (!manifest || typeof manifest !== 'object') {
    return null;
  }
  const entries = (manifest as Partial<PluginManifest>).extensions;
  if (!Array.isArray(entries) || entries.length === 0) {
    return null;
  }
  return entries.filter((entry): entry is string => typeof entry === 'string');
}

/**
 * extensions 目录三级展开：包内 omp/pi extensions 声明 → direct index → 一级子扫描。
 * 声明为权威：声明存在（即使全部条目失效）时约定回退不生效，
 * 防止陈旧声明被目录约定掩盖。
 */
function resolveExtensionDirectory(dir: string): string[] {
  const declared = readDeclaredExtensionEntries(dir);
  if (declared) {
    const files: string[] = [];
    for (const entry of declared) {
      const candidate = path.resolve(dir, entry);
      let stats: fs.Stats;
      try {
        stats = fs.statSync(candidate);
      } catch {
        // info 声明条目缺失即失效，不回退约定
        continue;
      }
      if (stats.isDirectory()) {
        const index = findDirectoryIndex(candidate, EXTENSION_DIRECTORY_OPTIONS.indexNames);
        if (index) {
          files.push(index);
        }
      } else {
        files.push(candidate);
      }
    }
    return files;
  }

  const directIndex = findDirectoryIndex(dir, EXTENSION_DIRECTORY_OPTIONS.indexNames);
  if (directIndex) {
    return [directIndex];
  }

  let children: string[] = [];
  try {
    children = fs.readdirSync(dir);
  } catch {
    // info 目录不可读按空展开处理
    return [];
  }
  if (EXTENSION_DIRECTORY_OPTIONS.sortChildren) {
    children.sort();
  }
  const files: string[] = [];
  for (const child of children) {
    const childPath = path.join(dir, child);
    let stats: fs.Stats;
    try {
      // info stat 跟随符号链接，与配置目录/已安装包行为一致
      stats = fs.statSync(childPath);
    } catch {
      continue;
    }
    if (stats.isDirectory()) {
      const childDeclared = readDeclaredExtensionEntries(childPath);
      if (childDeclared) {
        for (const entry of childDeclared) {
          const candidate = path.resolve(childPath, entry);
          try {
            if (fs.statSync(candidate).isFile()) {
              files.push(candidate);
            }
          } catch {
            // info 子声明条目缺失即跳过
          }
        }
        continue;
      }
      const index = findDirectoryIndex(childPath, EXTENSION_DIRECTORY_OPTIONS.indexNames);
      if (index) {
        files.push(index);
      }
    } else if (isModuleFile(child)) {
      files.push(childPath);
    }
  }
  return files;
}

/**
 * 解析单条 manifest 条目到可装载文件列表：
 * - 文件条目直接返回该文件；
 * - 目录条目按 expandDirectory 分流：extensions 走三级展开，
 *   tools/hooks/commands 仅接受 direct index（三级扫描与 extensions 声明
 *   不劫持非扩展目录条目，如 tools: "." 仍解析 ./index.ts）。
 * 无可用文件返回空数组（由上层标记缺失而非静默丢弃）。
 */
export function resolveManifestEntryFiles(joined: string, expandDirectory: boolean): string[] {
  let stats: fs.Stats;
  try {
    stats = fs.statSync(joined);
  } catch {
    return [];
  }
  if (!stats.isDirectory()) {
    return [joined];
  }
  if (expandDirectory) {
    return resolveExtensionDirectory(joined);
  }
  const index = findDirectoryIndex(joined, MANIFEST_ENTRY_INDEX_NAMES);
  return index ? [index] : [];
}

/** manifest 入口解析所需的最小插件视图（path + manifest + feature 选择） */
export type PluginManifestEntryInput = Pick<InstalledPlugin, 'path' | 'manifest' | 'enabledFeatures'> & Partial<Pick<InstalledPlugin, 'name' | 'version' | 'enabled'>>;

/**
 * 解析插件 manifest 条目（带缺失标记）：基础条目在前，启用 feature 条目在后。
 * enabledFeatures 为 null 时取 manifest default:true 的 feature 集。
 * 每条声明都有记录（含 resolvedPath: null），调用方可感知缺失条目。
 */
export function resolvePluginManifestEntries(
  plugin: PluginManifestEntryInput,
  key: PluginManifestEntryKey,
): ManifestEntryResolution[] {
  const declared: ManifestEntryResolution[] = [];
  const manifest = plugin.manifest;
  const expandDirectory = key === 'extensions';

  const resolveEntry = (entry: string): void => {
    const files = resolveManifestEntryFiles(path.join(plugin.path, entry), expandDirectory);
    if (files.length > 0) {
      for (const resolvedPath of files) {
        declared.push({ entry, resolvedPath });
      }
    } else {
      declared.push({ entry, resolvedPath: null });
    }
  };

  const base = manifest[key];
  if (base) {
    const entries = Array.isArray(base) ? base : [base];
    for (const entry of entries) {
      resolveEntry(entry);
    }
  }

  // info feature 条目：显式列表按名命中；null 按蓝本语义取 default:true 集
  const enabledSet = plugin.enabledFeatures === null ? null : new Set(plugin.enabledFeatures);
  if (manifest.features) {
    for (const [featName, feat] of Object.entries(manifest.features)) {
      const isActive = enabledSet === null ? feat.default === true : enabledSet.has(featName);
      if (!isActive) {
        continue;
      }
      const featureEntries = feat[key];
      if (featureEntries) {
        for (const entry of featureEntries) {
          resolveEntry(entry);
        }
      }
    }
  }

  return declared;
}

/** 解析插件某键全部可用文件路径（丢弃缺失条目，仅返回已解析路径） */
export function resolvePluginPaths(
  plugin: PluginManifestEntryInput,
  key: PluginManifestEntryKey,
): string[] {
  return resolvePluginManifestEntries(plugin, key)
    .map((item) => item.resolvedPath)
    .filter((resolvedPath): resolvedPath is string => resolvedPath !== null);
}
