/**
 * workspaceAncestorWalkCore — 祖先/用户级上下文文件读取与过滤（IO 经注入）。
 *
 * 负责按固定名沿祖先目录 walk-up（含 additive extra）读取项目级文件，
 * 以及读取用户级上下文目录；额外文件名按设置来源层分流，项目级 extra 不读用户目录；
 * 空文件不占位、点目录段跳过、支持禁用来源过滤。
 */

import type { ContextFile } from '../../prompt/contextFiles';
import type { SourceMeta } from '../../prompt/ruleTypes';
import type {
  AncestorContextInput,
  ExtraContextProvenance,
} from './workspaceAncestorContextCore';
import {
  calculateContextDepth,
  resolveAncestorBoundary,
  sameAncestorPath,
  type AncestorPathOps,
} from './workspaceAncestorPathCore';

/** 默认祖先遍历层数上限 */
export const DEFAULT_MAX_DEPTH = 32;

/** 项目级 walk-up 收集参数 */
export interface WalkedCollectArgs {
  /** 收集输入 */
  input: AncestorContextInput;
  /** 路径运算层 */
  ops: AncestorPathOps;
  /** 目标文件名 */
  fileNames: readonly string[];
  /** 是否作为 additive 旁挂 */
  additive: boolean;
  /** 告警收集 */
  warnings: string[];
}

/** 用户级收集参数 */
export interface UserCollectArgs {
  /** 收集输入 */
  input: AncestorContextInput;
  /** 路径运算层 */
  ops: AncestorPathOps;
  /** 目标文件名 */
  fileNames: readonly string[];
  /** 告警收集 */
  warnings: string[];
}

/** 判定被禁用来源的文件是否剔除 */
function isDisabledBySource(provider: string, baseName: string, input: AncestorContextInput): boolean {
  if (input.disabledProviders?.includes(provider)) {
    return true;
  }
  return input.disabledNames?.includes(baseName) === true;
}

/** 读取额外文件名来源层（名称去空白匹配；未声明返回 undefined） */
function readExtraProvenance(
  provenance: ExtraContextProvenance | undefined,
  name: string,
): string | undefined {
  if (!provenance) {
    return undefined;
  }
  if (name in provenance) {
    return provenance[name];
  }
  // info 兼容来源表键带空白：按去空白后的名称匹配
  for (const [key, source] of Object.entries(provenance)) {
    if (key.trim() === name) {
      return source;
    }
  }
  return undefined;
}

/** 判定额外名是否允许从用户目录读取（仅在显式 project/path 来源时门禁） */
function isExtraReadableFromUserDirs(input: AncestorContextInput, name: string): boolean {
  const source = readExtraProvenance(input.extraProvenance, name);
  return source !== 'project' && source !== 'path';
}

/** 用户级来源元数据 */
function userSource(provider: string, absPath: string): SourceMeta {
  return { provider, path: absPath, level: 'user' };
}

/** 项目级来源元数据 */
function projectSource(provider: string, absPath: string): SourceMeta {
  return { provider, path: absPath, level: 'project' };
}

/** 读取文件内容（吞掉异常，空串视作缺失） */
export function readContextContent(
  readFile: (absPath: string) => string | null,
  absPath: string,
  warnings: string[],
): string | null {
  try {
    const content = readFile(absPath);
    return content !== null && content !== '' ? content : null;
  } catch (error) {
    warnings.push(`上下文读取失败: ${absPath} (${error instanceof Error ? error.message : String(error)})`);
    return null;
  }
}

/** 按固定名在祖先目录 walk-up 收集项目级上下文（含 additive extra） */
export function collectWalkedFiles(args: WalkedCollectArgs): ContextFile[] {
  const { input, ops, fileNames, additive, warnings } = args;
  const { boundary, includeBoundary, excludeHome } = resolveAncestorBoundary(input, ops);
  const home = input.home ? ops.resolve(input.home) : null;
  const maxDepth = input.maxDepth ?? DEFAULT_MAX_DEPTH;
  const out: ContextFile[] = [];
  let current = ops.resolve(input.cwd);
  let levels = 0;
  for (;;) {
    if (levels > maxDepth) {
      break;
    }
    const atBoundary = sameAncestorPath(current, boundary, ops);
    const atHome = excludeHome && home !== null && sameAncestorPath(current, home, ops);
    const dirBase = ops.resolve(current).split(ops.sep).pop() ?? '';
    // info 位于主目录副本或未纳入的终止目录时跳过读取；点目录段归属配置目录 provider
    if (!atHome && !(atBoundary && !includeBoundary) && !dirBase.startsWith('.')) {
      for (const name of fileNames) {
        const absPath = ops.join(current, name);
        const provider = additive ? 'custom-context' : 'agents-md';
        if (isDisabledBySource(provider, name, input)) {
          continue;
        }
        const content = readContextContent(input.readFile, absPath, warnings);
        if (content === null) {
          continue;
        }
        out.push({
          path: absPath,
          content,
          level: 'project',
          depth: calculateContextDepth(input.cwd, current, ops),
          ...(additive || name === 'RULES.md' ? { additive: true } : {}),
          _source: projectSource(provider, absPath),
        });
      }
    }
    if (atBoundary) {
      break;
    }
    const parent = ops.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
    levels += 1;
  }
  return out;
}

/** 读取用户级上下文目录（固定名后接 extra 名） */
export function collectUserFiles(args: UserCollectArgs): ContextFile[] {
  const { input, ops, fileNames, warnings } = args;
  const out: ContextFile[] = [];
  for (const dir of input.userDirs ?? []) {
    for (const name of fileNames) {
      const isExtra = (input.extraNames ?? []).includes(name);
      // info 项目级额外名只从项目祖先读取，禁止从用户目录拉同名文件（用户级与缺省仍读）
      if (isExtra && !isExtraReadableFromUserDirs(input, name)) {
        continue;
      }
      const provider = isExtra ? 'custom-context' : 'user';
      if (isDisabledBySource(provider, name, input)) {
        continue;
      }
      const absPath = ops.join(dir, name);
      const content = readContextContent(input.readFile, absPath, warnings);
      if (content === null) {
        continue;
      }
      out.push({
        path: absPath,
        content,
        level: 'user',
        ...(name === 'RULES.md' || isExtra ? { additive: true } : {}),
        _source: userSource(provider, absPath),
      });
    }
  }
  return out;
}
