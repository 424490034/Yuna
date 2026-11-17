// info 搜索类工具（grep/glob/ast-grep/jfind 等）的审批根键派生
// info 搜索调用不点名单文件，而是以一个或多个搜索根为范围：文件根报文件键、
// info 单层目录根报目录键、递归目录根报树键（目录授权不误放行递归搜索）；
// info 公网 URL 根免审（内容本就公开），内网 URL 根按目标键审，未解析根不产键

import * as fs from 'node:fs';
import * as path from 'node:path';

import { IdeUrlRouter } from '../../ide/chat/ideUrlRouterCore';
import {
  approvalCacheKeyForPath,
  approvalDirectoryKey,
  approvalTargetKey,
  approvalTreeSearchKey,
  isReadableWebUrl,
  shouldExemptPublicUrlRead,
} from './approvalTargets';

// info 执行侧路径列表分隔符（a;b / a,b / 空白分隔的多根形态）
export const APPROVAL_ROOT_DELIMITERS = /[;,\s]+/;

// info glob 字符探测（首 glob 字符之前的前缀即实际被遍历的基目录）
const GLOB_CHARS_RE = /[*?[{]/;

/**
 * 一条原始搜索根的候选举证：执行侧会把 `a;b`、`a,b` 与空白列表扇出为多根，
 * 只为整串建键会漏掉真正被遍历的每一根——漏报键的搜索会被自动放行。
 * 不可解析的片段在下游被丢弃，此处多列候选只会多出真实存在的键。
 */
export function approvalRootCandidates(rawRoot: string): string[] {
  const parts = rawRoot.split(APPROVAL_ROOT_DELIMITERS).filter((part) => part.length > 0);
  return parts.length <= 1 ? [rawRoot] : [rawRoot, ...parts];
}

/** glob 根的拆分结果：实际被遍历的基目录 + 是否递归（模式含 **） */
export interface SearchBaseSplit {
  /** glob 字符前缀的基目录（无 glob 字符时即根自身） */
  base: string;
  /** 模式是否含 **（递归下探子目录） */
  recursive: boolean;
}

/**
 * 把 glob 形态搜索根拆为「实际遍历基目录 + 是否递归」。
 * `src/` + 星号星号 + `/x.ts` 形态模式的键取自 src 目录而非模式串；
 * 无 glob 字符时基目录即根自身。
 */
export function splitGlobSearchBase(root: string): SearchBaseSplit {
  const globIndex = root.search(GLOB_CHARS_RE);
  if (globIndex === -1) {
    return { base: root, recursive: false };
  }
  const prefix = root.slice(0, globIndex);
  const lastSep = Math.max(prefix.lastIndexOf('/'), prefix.lastIndexOf('\\'));
  const base = lastSep === -1 ? '.' : prefix.slice(0, lastSep);
  return { base: base === '' ? root.slice(0, 1) : base, recursive: root.includes('**') };
}

/**
 * 单个可解析搜索根的审批键：文件报文件键、目录按递归性报表键或目录键、
 * 已注册内部 URL 取归一键、公网 URL 免审（undefined）、其余不产键。
 */
function searchRootApprovalKey(root: string, cwd: string, recursive: boolean): string | undefined {
  if (root.length === 0) {
    return undefined;
  }
  if (isReadableWebUrl(root)) {
    // info 公网 URL 读免审（shouldExemptPublicUrlRead 唯一生产接线：true → 不产键即跳过审批检查）；
    // info 内网主机与文件同审（产目标键进入审批链）
    return shouldExemptPublicUrlRead(root) ? undefined : approvalTargetKey(cwd, root);
  }
  const router = IdeUrlRouter.instance();
  const normalized = router.normalize(root);
  if (router.canHandle(normalized)) {
    return approvalTargetKey(cwd, root);
  }
  const absolute = path.isAbsolute(root) ? path.resolve(root) : path.resolve(cwd, root);
  try {
    if (!fs.statSync(absolute).isDirectory()) {
      return approvalTargetKey(cwd, root);
    }
    const directoryKey = approvalDirectoryKey(absolute);
    return recursive ? approvalTreeSearchKey(directoryKey) : directoryKey;
  } catch {
    // info 不存在的路径搜不出内容也报不了错，无值得记住的东西
    return undefined;
  }
}

/** 搜索审批键派生入参（对象入参：选项较多，避免长位置参数） */
export interface SearchApprovalTargetsInput {
  /** 模型传入的原始搜索根列表（空数组视为 cwd 单根） */
  roots: readonly string[];
  /** 会话工作目录（相对根的解析基准） */
  cwd: string;
  /** 调用方自己的 glob 根拆基（如 glob 模式取非 glob 前缀基目录） */
  splitBase?: (root: string) => string;
  /** 该根是否递归下探（grep 恒递归；glob 仅 ** 模式递归） */
  isRecursive?: (root: string) => boolean;
  /** 跳过候选（调用方自有列表语法的无效段，如 grep 的 !glob 排除项） */
  skipCandidate?: (candidate: string, wholeList: boolean) => boolean;
}

/**
 * 一次搜索调用的全部审批键；无任何根可解析时返回 undefined。
 * 缺省 path 的调用以 cwd 为根（工具真实搜索的目录）；显式给出但解析不出
 * 的根（公网 URL / 不存在路径）不产键。
 */
export function searchApprovalCacheTargets(
  input: SearchApprovalTargetsInput,
): readonly string[] | undefined {
  const keys = new Set<string>();
  for (const rawRoot of input.roots.length > 0 ? input.roots : ['.']) {
    const root = rawRoot.trim();
    if (root.length === 0) {
      continue;
    }
    const candidates = approvalRootCandidates(root);
    for (const [index, candidate] of candidates.entries()) {
      const wholeList = candidates.length > 1 && index === 0;
      if (input.skipCandidate?.(candidate, wholeList)) {
        continue;
      }
      const split = input.splitBase ? { base: input.splitBase(candidate), recursive: input.isRecursive?.(candidate) ?? true } : splitGlobSearchBase(candidate);
      const key = searchRootApprovalKey(
        split.base.replace(/\\/g, '/'),
        input.cwd,
        split.recursive,
      );
      if (key !== undefined) {
        keys.add(key);
      }
    }
  }
  return keys.size > 0 ? [...keys] : undefined;
}

/**
 * 为 grep 类（无 glob 拆基、恒递归）搜索根派生审批键的便捷形态。
 * @param roots 原始搜索根列表
 * @param cwd 会话工作目录
 */
export function grepApprovalCacheTargets(
  roots: readonly string[],
  cwd: string,
): readonly string[] | undefined {
  return searchApprovalCacheTargets({
    roots,
    cwd,
    splitBase: (root) => root,
    isRecursive: () => true,
    // info `!glob` 是排除项，不授予任何搜索范围；字面存在的 `!name` 文件仍按文件键审批
    skipCandidate: (candidate) => isGrepExclusionCandidate(candidate, cwd),
  });
}

/**
 * 判定 grep 根候选是否为排除 glob：
 * 以 `!` 开头且去掉 `!` 后不是磁盘上真实存在的字面路径。
 */
export function isGrepExclusionCandidate(candidate: string, cwd: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed.startsWith('!')) {
    return false;
  }
  try {
    // info 名字本身以 `!` 开头的真实文件仍会被 grep 搜索，需保留审批键
    fs.statSync(path.resolve(cwd, trimmed));
    return false;
  } catch {
    return true;
  }
}

/**
 * 为 glob 类（模式拆基、仅 ** 递归）搜索根派生审批键的便捷形态。
 * @param roots 原始搜索根/模式列表
 * @param cwd 会话工作目录
 */
export function globApprovalCacheTargets(
  roots: readonly string[],
  cwd: string,
): readonly string[] | undefined {
  return searchApprovalCacheTargets({
    roots,
    cwd,
    splitBase: (root) => splitGlobSearchBase(root).base,
    isRecursive: (root) => splitGlobSearchBase(root).recursive,
  });
}

// info 文件键再导出：搜索根命中文件时与 read 同键（供消费方组装 grant 使用）
export { approvalCacheKeyForPath };
