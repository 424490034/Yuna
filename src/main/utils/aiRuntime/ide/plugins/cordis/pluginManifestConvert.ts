/**
 * pluginManifestConvert — 外部插件清单 → 统一元数据转换。
 *
 * 支持三种输入格式（按探测顺序）：
 *   1. dsh-bundle      package.json 的 `dsh.bundle.patch` 指向 cordis.patch.yml；
 *                      或声明 cordis 对等依赖 + 模块入口的 cordis 插件包
 *   2. claude-plugin   `.claude-plugin/plugin.json`（本仓命名空间与根位置兼容）
 *   3. skills-only     无清单，仅 skills/<slug>/SKILL.md 资源包
 *
 * 硬约束：
 *   - 只读源文件，**绝不改写依赖声明**（重转可复现）
 *   - 无法识别时抛可读错误（含已探测路径），由调用方决定是否降级
 */
import fs from 'node:fs';
import path from 'node:path';
import { applyEntryPatches, type PatchOptions } from '@deepseek-ai/cordis-plugin-include';

import { parseBundlePatchDocument } from './cordisBaseBundlePatch';
import { readExportsRootEntry } from '../pluginEntryResolve';

import {
  isRecognizedPluginDirectorySync,
  isPathInsideRoot,
  resolvePluginManifestPathSync,
} from '../pluginFs';

/** 支持的源格式 */
export type ConvertedPluginFormat = 'dsh-bundle' | 'claude-plugin' | 'skills-only';

/** 转换结果（统一元数据视图） */
export interface ConvertedPluginManifest {
  /** 源格式 */
  format: ConvertedPluginFormat;
  /** 包名（无清单时为目录名） */
  packageName: string;
  /** 版本（无则 null） */
  version: string | null;
  /**
   * 入口模块标识符：
   *   dsh-bundle → 优先本包 package.json 的 exports["."] / main；
   *                无自身入口时回退 cordis.patch.yml 首个 insert 行的 name；
   *                或 cordis 插件包的 package.json.main；
   *   claude-plugin / skills-only → null（纯资源，无代码入口）
   */
  entryModule: string | null;
  /** 贡献目录（绝对路径，缺省为 null） */
  contributions: {
    /** 技能根目录（skills/<slug>/SKILL.md） */
    skillsDir: string | null;
  };
  /** 原始声明字段（用于溯源与重转，不含包名/版本等已提取项） */
  originFields: Record<string, unknown>;
}

/** cordis.patch.yml 的补丁层（patch 语义由 cordis-plugin-include 提供） */
type CordisPatchLayer = PatchOptions;

/**
 * 判断目录下是否存在技能贡献（skills/<slug>/SKILL.md）
 *
 * @param pluginDir 插件根目录
 * @returns 技能根目录绝对路径；不存在时 null
 */
function detectSkillsDir(pluginDir: string): string | null {
  const skillsDir = path.join(pluginDir, 'skills');
  if (!fs.existsSync(skillsDir) || !fs.statSync(skillsDir).isDirectory()) {
    return null;
  }
  const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
  const hasSkillMarkdown = entries.some(
    (entry) => entry.isDirectory() && fs.existsSync(path.join(skillsDir, entry.name, 'SKILL.md')),
  );
  return hasSkillMarkdown ? skillsDir : null;
}

/**
 * 安全读取 JSON 文件
 *
 * @param filePath 文件路径
 * @returns 解析后的对象；文件缺失或非法时抛错
 */
function readJsonObject(filePath: string): Record<string, unknown> {
  const raw = fs.readFileSync(filePath, 'utf8');
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('JSON 根节点必须为对象');
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`无法解析 JSON 文件 ${filePath}: ${reason}`);
  }
}

/**
 * 从 cordis.patch.yml 提取首个插入模块标识符
 *
 * 使用 cordis 的补丁语义（与运行时装载同一套 insert/config 展开规则），
 * 避免自写解析与真实装载行为分叉。
 *
 * 注意：补丁展开结果的形态随 cordis-plugin-include 版本而变——
 * 旧版返回条目数组，新版返回 `{ data: 条目数组, index }` 容器，二者都要兼容。
 *
 * @param patchPath cordis.patch.yml 绝对路径
 * @returns 模块标识符；无法提取时 null
 */
function firstInsertedModuleName(patchPath: string): string | null {
  if (!fs.existsSync(patchPath)) {
    throw new Error(`dsh.bundle.patch 指向的 cordis.patch.yml 不存在: ${patchPath}`);
  }
  const raw = fs.readFileSync(patchPath, 'utf8');
  let parsed: unknown;
  try {
    // info 与运行时同一套解析（含 `!!js` 自定义 tag）：避免 `!!js` 触发 UnresolvedTag 告警
    parsed = parseBundlePatchDocument(raw).toJS();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`无法解析 cordis.patch.yml ${patchPath}: ${reason}`);
  }
  // info 补丁层按序应用；无匹配层的告警只用于诊断，转换过程不输出
  const layers = (Array.isArray(parsed) ? parsed : [parsed]).filter(
    (layer): layer is CordisPatchLayer => Boolean(layer) && typeof layer === 'object',
  );
  const applied: unknown = applyEntryPatches([], layers, () => undefined);
  // info 归一展开结果：新版为 { data: Entry[] }，旧版直接是 Entry[]
  const list = Array.isArray(applied)
    ? applied
    : Array.isArray((applied as { data?: unknown } | null)?.data)
      ? ((applied as { data: unknown[] }).data)
      : [];
  for (const entry of list) {
    const name = (entry as { name?: unknown } | null)?.name;
    if (typeof name === 'string' && name.trim().length > 0) {
      return name.trim();
    }
  }
  return null;
}

/**
 * 读取本包自身声明的代码入口（exports["."] 优先，其次 main）
 *
 * @param pkg package.json 解析结果
 * @returns 入口声明；无自身入口时 null
 */
function readOwnPackageEntry(pkg: Record<string, unknown>): string | null {
  const fromExports = readExportsRootEntry(pkg.exports);
  if (fromExports) {
    return fromExports;
  }
  const main = pkg.main;
  return typeof main === 'string' && main.trim().length > 0 ? main.trim() : null;
}

/**
 * 判定 package.json 是否为 cordis 插件包（无 bundle 清单时的标准形态）
 *
 * 判据为机械特征：声明 `@deepseek-ai/cordis` 作为 peerDependency 且有模块入口。
 * 生态里的能力插件（工具/命令/技能）普遍是这种形态，不会自带 cordis.patch.yml。
 *
 * @param pkg package.json 解析结果
 * @returns 入口模块标识符；不符合 cordis 插件包形态时 null
 */
function readCordisPluginEntry(pkg: Record<string, unknown>): string | null {
  const peer = pkg.peerDependencies;
  if (typeof peer !== 'object' || peer === null) {
    return null;
  }
  if (!Object.prototype.hasOwnProperty.call(peer, '@deepseek-ai/cordis')) {
    return null;
  }
  const main = pkg.main;
  return typeof main === 'string' && main.trim().length > 0 ? main.trim() : null;
}

/**
 * 读取 package.json 中的 dsh.bundle.patch 声明
 *
 * @param pkg package.json 解析结果
 * @returns patch 相对路径；未声明时 null
 */
function readDshBundlePatch(pkg: Record<string, unknown>): string | null {
  const dsh = pkg.dsh;
  if (typeof dsh !== 'object' || dsh === null) {
    return null;
  }
  const bundle = (dsh as { bundle?: unknown }).bundle;
  if (typeof bundle !== 'object' || bundle === null) {
    return null;
  }
  const patch = (bundle as { patch?: unknown }).patch;
  if (typeof patch === 'string' && patch.trim().length > 0) {
    return patch.trim();
  }
  // info patch 允许为数组（多 patch 层），取首个作为主入口提示
  if (Array.isArray(patch)) {
    const first = patch.find((item): item is string => typeof item === 'string' && item.trim().length > 0);
    return first?.trim() ?? null;
  }
  return null;
}

/**
 * 转换外部插件清单为统一元数据
 *
 * @param pluginDir 插件根目录绝对路径
 * @returns 统一元数据
 */
export function convertPluginManifest(pluginDir: string): ConvertedPluginManifest {
  if (!fs.existsSync(pluginDir) || !fs.statSync(pluginDir).isDirectory()) {
    throw new Error(`插件目录不存在: ${pluginDir}`);
  }

  const pkgPath = path.join(pluginDir, 'package.json');
  const pkg = fs.existsSync(pkgPath) ? readJsonObject(pkgPath) : null;
  const packageName =
    typeof pkg?.name === 'string' && pkg.name.trim().length > 0
      ? pkg.name.trim()
      : path.basename(pluginDir);
  const version = typeof pkg?.version === 'string' ? pkg.version : null;
  const skillsDir = detectSkillsDir(pluginDir);

  // info 格式 1：dsh bundle（package.json 声明 dsh.bundle.patch）
  const dshPatch = pkg ? readDshBundlePatch(pkg) : null;
  if (pkg && dshPatch) {
    const patchPath = path.resolve(pluginDir, dshPatch);
    // info 安全边界：patch 路径不得逃出插件目录
    if (!isPathInsideRoot(patchPath, pluginDir)) {
      throw new Error(`dsh.bundle.patch 指向插件目录之外: ${dshPatch}`);
    }
    if (!fs.existsSync(patchPath)) {
      throw new Error(`dsh.bundle.patch 指向的 cordis.patch.yml 不存在: ${patchPath}`);
    }
    // info 入口优先取本包自身 package.json 的 exports["."] / main：
    //      patch 首行常是依赖子行（如 @deepseek-ai/dsh-agent-preset），不能当插件主入口
    const ownEntry = readOwnPackageEntry(pkg);
    const entryModule = ownEntry ?? firstInsertedModuleName(patchPath);
    return {
      format: 'dsh-bundle',
      packageName,
      version,
      entryModule,
      contributions: { skillsDir },
      originFields: { dsh: pkg.dsh },
    };
  }

  // info 格式 1b：cordis 插件包（声明 cordis 对等依赖 + 模块入口，无 bundle 清单）
  const cordisEntry = pkg ? readCordisPluginEntry(pkg) : null;
  if (pkg && cordisEntry) {
    return {
      format: 'dsh-bundle',
      packageName,
      version,
      entryModule: cordisEntry,
      contributions: { skillsDir },
      originFields: { main: cordisEntry },
    };
  }

  // info 格式 2：claude 生态清单（本仓命名空间 / 根位置 / .claude-plugin）
  const manifestPath = resolvePluginManifestPathSync(pluginDir);
  if (manifestPath) {
    const manifest = readJsonObject(manifestPath);
    const manifestName =
      typeof manifest.name === 'string' && manifest.name.trim().length > 0
        ? manifest.name.trim()
        : packageName;
    return {
      format: 'claude-plugin',
      packageName: manifestName,
      version: typeof manifest.version === 'string' ? manifest.version : version,
      entryModule: null,
      contributions: { skillsDir },
      originFields: { manifestPath, manifest },
    };
  }

  // info 格式 3：纯 skills 资源包（无清单但有技能目录）
  if (skillsDir && isRecognizedPluginDirectorySync(pluginDir)) {
    return {
      format: 'skills-only',
      packageName,
      version,
      entryModule: null,
      contributions: { skillsDir },
      originFields: {},
    };
  }

  // info 兜底：纯 skills 包可能目录名不被 isRecognized 认可，仍按技能目录判定
  if (skillsDir) {
    return {
      format: 'skills-only',
      packageName,
      version,
      entryModule: null,
      contributions: { skillsDir },
      originFields: {},
    };
  }

  throw new Error(
    `无法识别插件格式: ${pluginDir}（已探测 dsh.bundle / .claude-plugin / skills/ 均未命中）`,
  );
}
