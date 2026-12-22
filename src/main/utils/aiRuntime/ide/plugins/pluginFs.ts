/**
 * pluginFs — 插件容器磁盘约定（清单多形态定位 + 安装元数据 + JSON 工具）
 *
 * 清单识别顺序（三位置双生态 + 自有格式兼容）：
 *   <pluginDir>/async.plugin.json            （自有格式，一期兼容）
 *   <pluginDir>/.omp-plugin/plugin.json      （本仓生态命名空间，优先于旧生态位置）
 *   <pluginDir>/plugin.json                  （生态标准根位置）
 *   <pluginDir>/.claude-plugin/plugin.json   （claude 生态）
 *   <pluginDir>/.codex-plugin/plugin.json    （codex 生态）
 * 安装元数据：<pluginDir>/.yuna-plugin.json（市场归属/版本/安装时间）
 */
import fs from 'node:fs';
import path from 'node:path';

import { writeFileAtomicallySync } from '../../core/atomicFile';
import type { PluginSignatureStatus } from './pluginIntegrityCore';

/** 安装元数据文件名 */
export const YUNA_PLUGIN_META_FILE = '.yuna-plugin.json';

/** 本仓生态清单目录名 */
const OMP_PLUGIN_DIR = '.omp-plugin';

/** claude 生态清单目录名 */
const CLAUDE_PLUGIN_DIR = '.claude-plugin';

/** codex 生态清单目录名 */
const CODEX_PLUGIN_DIR = '.codex-plugin';

/** 承载清单的约定目录集合（内容根从其父目录算起） */
const MANIFEST_PLUGIN_DIRS = new Set([OMP_PLUGIN_DIR, CLAUDE_PLUGIN_DIR, CODEX_PLUGIN_DIR]);

/** 安装元数据（市场安装时写入，本地直装可缺省） */
export interface YunaPluginInstallMeta {
  /** 插件唯一 id（<pluginName>@<marketplaceName>） */
  pluginId?: string;
  /** 插件名 */
  pluginName?: string;
  /** 来源市场名（本地安装为空） */
  marketplaceName?: string;
  /** 安装时的版本 */
  version?: string;
  /** 安装时间（ISO 8601） */
  installedAt?: string;
  /** 来源类型（relative/github/git/url 等） */
  sourceKind?: string;
  /** 来源标识（市场名 / 原目录 / 仓库地址；用于溯源与重装复核） */
  sourceRef?: string | null;
  /** 源提交号（git 类远程源可解析时记录，便于复现安装内容） */
  sourceCommit?: string | null;
  /** 是否停用 */
  disabled?: boolean;
  /** 安装时锁定的内容摘要（sha256） */
  digest?: string;
  /** 安装时签名校验状态 */
  signatureStatus?: PluginSignatureStatus;
  /** 签名密钥标识 */
  signatureKeyId?: string;
}

/** 依次返回第一个存在的文件路径（全部缺失返回 null） */
function firstExistingFile(paths: string[]): string | null {
  for (const candidate of paths) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // info 忽略探测异常，继续尝试下一个候选
    }
  }
  return null;
}

/** 插件清单候选路径（自有格式优先，其次本仓命名空间与双生态位置） */
export function pluginManifestCandidatePaths(pluginDir: string): string[] {
  return [
    path.join(pluginDir, 'async.plugin.json'),
    path.join(pluginDir, OMP_PLUGIN_DIR, 'plugin.json'),
    path.join(pluginDir, 'plugin.json'),
    path.join(pluginDir, CLAUDE_PLUGIN_DIR, 'plugin.json'),
    path.join(pluginDir, CODEX_PLUGIN_DIR, 'plugin.json'),
  ];
}

/** 兼容生态清单候选路径（本仓命名空间优先，其次根位置与 .claude-plugin 目录） */
export function claudePluginManifestCandidatePaths(pluginDir: string): string[] {
  return [
    path.join(pluginDir, OMP_PLUGIN_DIR, 'plugin.json'),
    path.join(pluginDir, 'plugin.json'),
    path.join(pluginDir, CLAUDE_PLUGIN_DIR, 'plugin.json'),
  ];
}

/** codex 生态清单候选路径（仅 .codex-plugin 目录） */
export function codexPluginManifestCandidatePaths(pluginDir: string): string[] {
  return [path.join(pluginDir, CODEX_PLUGIN_DIR, 'plugin.json')];
}

/** 定位插件清单（自有格式优先，其次本仓命名空间与双生态位置） */
export function resolvePluginManifestPathSync(pluginDir: string): string | null {
  return firstExistingFile(pluginManifestCandidatePaths(pluginDir));
}

/** 定位兼容生态清单（本仓命名空间优先，其次根位置与 .claude-plugin 目录） */
export function resolveClaudePluginManifestPathSync(pluginDir: string): string | null {
  return firstExistingFile(claudePluginManifestCandidatePaths(pluginDir));
}

/** 定位 codex 生态清单（仅 .codex-plugin 目录） */
export function resolveCodexPluginManifestPathSync(pluginDir: string): string | null {
  return firstExistingFile(codexPluginManifestCandidatePaths(pluginDir));
}

/** 判断清单文件是否为自有 async.plugin.json 格式 */
export function isLegacyYunaManifestPath(manifestPath: string): boolean {
  return path.basename(manifestPath).toLowerCase() === 'async.plugin.json';
}

/** 定位插件 LSP 声明（.lsp.json 根位置或 .claude-plugin 目录） */
export function resolvePluginLspConfigPathSync(pluginDir: string): string | null {
  return firstExistingFile([
    path.join(pluginDir, '.lsp.json'),
    path.join(pluginDir, CLAUDE_PLUGIN_DIR, '.lsp.json'),
  ]);
}

/** 是否为可识别的插件目录（存在任一形态清单、LSP 声明或 cordis 插件包声明） */
export function isRecognizedPluginDirectorySync(pluginDir: string): boolean {
  return Boolean(
    resolvePluginManifestPathSync(pluginDir) ||
      resolvePluginLspConfigPathSync(pluginDir) ||
      resolveCordisPackageEntrySync(pluginDir),
  );
}

/**
 * 目录是否为「已落盘的 npm 包但非插件形态」——即包内存在 package.json（包已真实下载/复制），
 * 但既无任一形态清单、也无 LSP 声明、也不满足 cordis 插件包判据。
 *
 * 官方 dsh 语义（plugin-manager operations.ts / tools.ts）：无 `dsh.bundle` 声明的包
 * 以 `not-bundle` 拒绝管理（"The package declares no dsh.bundle and cannot be managed
 * as a plugin; install a DSH plugin bundle instead."）。此判定用于安装终判处把
 * 「包下载成功但不是插件」与「来源目录不存在/空目录」区分开，报出官方同义错误码。
 */
export function isNonPluginPackageDirectorySync(pluginDir: string): boolean {
  if (!fs.existsSync(path.join(pluginDir, 'package.json'))) {
    return false;
  }
  return !isRecognizedPluginDirectorySync(pluginDir);
}

/** cordis 插件包识别结果（无清单文件的能力插件形态） */
export interface CordisPackageMeta {
  /** 包名 */
  name: string;
  /** 版本 */
  version: string | null;
  /** 描述 */
  description: string | null;
  /** 模块入口（package.json.main） */
  entry: string;
}

/**
 * 读取 package.json 中的 dsh.bundle 补丁声明并校验补丁文件存在。
 *
 * 新版官方 bundle 插件的标准形态：`dsh.bundle.patch` 指向相对路径的 cordis 补丁清单，
 * 且**不声明** `@deepseek-ai/cordis` 对等依赖（对等依赖改为按具体能力包声明）。
 * 仅当声明的补丁文件确实存在时才采信，避免把残缺包当插件。
 *
 * @param pluginDir 插件目录
 * @param pkg 已解析的 package.json 对象
 * @returns 补丁清单绝对路径；不构成合法 bundle 声明时 null
 */
function resolveDshBundlePatchSync(pluginDir: string, pkg: Record<string, unknown>): string | null {
  const dsh = pkg.dsh;
  if (!dsh || typeof dsh !== 'object' || Array.isArray(dsh)) {
    return null;
  }
  const bundle = (dsh as { bundle?: unknown }).bundle;
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
    return null;
  }
  const patch = (bundle as { patch?: unknown }).patch;
  const declared = Array.isArray(patch) ? patch : [patch];
  for (const item of declared) {
    if (typeof item !== 'string' || !item.trim()) {
      continue;
    }
    const patchPath = path.resolve(pluginDir, item.trim());
    // info 补丁必须落在插件目录内且真实存在
    if (isPathInsideRoot(patchPath, pluginDir) && fs.existsSync(patchPath)) {
      return patchPath;
    }
  }
  return null;
}

/**
 * 识别 cordis 插件包（无清单文件的标准形态）。
 *
 * 判据为机械特征，两条任一成立即可：
 *   1. 旧形态：package.json 声明 `@deepseek-ai/cordis` 作为对等依赖且有模块入口
 *   2. 新形态：package.json 声明 `dsh.bundle.patch` 且补丁文件存在，并有模块入口
 * 生态里的能力插件（工具/命令/技能）普遍是这两种形态，不会自带 plugin.json。
 *
 * @param pluginDir 插件目录
 * @returns 包元数据；不符合 cordis 插件包形态时 null
 */
export function readCordisPackageMetaSync(pluginDir: string): CordisPackageMeta | null {
  const pkgPath = path.join(pluginDir, 'package.json');
  let parsed: unknown;
  try {
    if (!fs.existsSync(pkgPath) || !fs.statSync(pkgPath).isFile()) {
      return null;
    }
    parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const pkg = parsed as Record<string, unknown>;
  const main = typeof pkg.main === 'string' ? pkg.main.trim() : '';
  if (!main) {
    return null;
  }
  const peer = pkg.peerDependencies;
  const hasCordisPeer =
    Boolean(peer) &&
    typeof peer === 'object' &&
    !Array.isArray(peer) &&
    Object.prototype.hasOwnProperty.call(peer, '@deepseek-ai/cordis');
  // info 两条判据任一成立即认定为 cordis 插件包
  if (!hasCordisPeer && !resolveDshBundlePatchSync(pluginDir, pkg)) {
    return null;
  }
  const name = typeof pkg.name === 'string' && pkg.name.trim() ? pkg.name.trim() : path.basename(pluginDir);
  return {
    name,
    version: typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : null,
    description: typeof pkg.description === 'string' && pkg.description.trim() ? pkg.description.trim() : null,
    entry: main,
  };
}

/** 识别 cordis 插件包的入口模块标识符（非 cordis 包返回 null） */
export function resolveCordisPackageEntrySync(pluginDir: string): string | null {
  return readCordisPackageMetaSync(pluginDir)?.entry ?? null;
}

/** 定位市场清单（输入为 marketplace.json 文件或含清单的目录） */
export function resolveMarketplaceManifestPathSync(inputPath: string): string | null {
  try {
    const abs = path.resolve(inputPath);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return path.basename(abs).toLowerCase() === 'marketplace.json' ? abs : null;
    }
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
      return firstExistingFile([
        path.join(abs, OMP_PLUGIN_DIR, 'marketplace.json'),
        path.join(abs, CLAUDE_PLUGIN_DIR, 'marketplace.json'),
        path.join(abs, 'marketplace.json'),
      ]);
    }
  } catch {
    // info 输入路径异常按未找到处理
  }
  return null;
}

/** 由清单路径推导插件内容根（清单在约定目录内时取其父目录） */
export function pluginContentRootFromManifestPath(manifestPath: string): string {
  const abs = path.resolve(manifestPath);
  const parent = path.dirname(abs);
  return MANIFEST_PLUGIN_DIRS.has(path.basename(parent).toLowerCase()) ? path.dirname(parent) : parent;
}

/** 读取安装元数据（缺失或损坏返回 null） */
export function readYunaPluginInstallMetaSync(pluginDir: string): YunaPluginInstallMeta | null {
  const metaPath = path.join(pluginDir, YUNA_PLUGIN_META_FILE);
  try {
    if (!fs.existsSync(metaPath) || !fs.statSync(metaPath).isFile()) {
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as YunaPluginInstallMeta;
  } catch {
    return null;
  }
}

/** 原子写 JSON（临时文件 + rename，避免半写状态；Windows 目标被占用时走备份回滚） */
export function writeJsonAtomic(filePath: string, data: unknown): void {
  writeFileAtomicallySync(filePath, JSON.stringify(data, null, 2));
}

/** 读取 JSON 文件（缺失/损坏返回 null；兼容 UTF-8 BOM——Windows 编辑器常见产物） */
export function readJsonFile<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return null;
    }
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** 判断候选路径是否位于根目录内部（含等于根自身） */
export function isPathInsideRoot(candidate: string, root: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(candidate));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** 安全删除目标（目录或文件；不存在静默跳过） */
export function safeRemove(targetPath: string): void {
  try {
    if (fs.existsSync(targetPath)) {
      fs.rmSync(targetPath, { recursive: true, force: true });
    }
  } catch {
    // info 删除失败静默忽略（缓存清理非关键路径）
  }
}
