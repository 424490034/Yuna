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

/** 是否为可识别的插件目录（存在任一形态清单或 LSP 声明） */
export function isRecognizedPluginDirectorySync(pluginDir: string): boolean {
  return Boolean(resolvePluginManifestPathSync(pluginDir) || resolvePluginLspConfigPathSync(pluginDir));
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
