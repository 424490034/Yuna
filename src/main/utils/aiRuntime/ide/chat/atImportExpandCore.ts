/**
 * atImportExpandCore — 规则文件内 @path 引用内联展开纯核心（洋葱圈 Core 层）
 * 语义：相对路径以导入文件所在目录为解析起点，命中则内联目标全文（目标内 @ 继续递归）；
 * 递归深度受限、环路截断并告警、缺失文件保留原 @path token 不替换、单文件内容超限截断。
 * 文件读取经 reader 注入，缺省内置同步读取；无引用内容原样返回。
 * 语法解析（引用 token 识别/fence 分段）见 atImportCore。
 */

import os from 'node:os';
import path from 'node:path';

import { collectLineRefs, splitFenceSegments } from './atImportCore';
import { defaultAtImportReader } from './atImportStringBlockReader';

// info 字符串块加载器与缓存能力对外透出（既有调用方仍从本模块导入）
export {
  AT_IMPORT_READER_CACHE_MAX,
  clearAtImportReaderCache,
  createStringBlockReader,
  type StringBlockReader,
} from './atImportStringBlockReader';
export { defaultAtImportReader };

/** 递归展开深度上限（超出后引用保留原 token 不再内联） */
export const AT_IMPORT_MAX_DEPTH = 5;

/** 单个顶层文档成功展开引用总数上限（防指数扇出撑爆输出预算） */
export const AT_IMPORT_MAX_EXPANSIONS = 256;

/** 单个被引用文件的内容上限（字符；与本仓 @ 引用内联单文件上限同值） */
export const AT_IMPORT_FILE_MAX_CHARS = 60_000;

/** 展开选项（home 供 ~ 解析注入；sourcePath 注册进环路防护集防自引用） */
export interface ExpandAtImportsOptions {
  /** 递归深度上限（缺省 AT_IMPORT_MAX_DEPTH） */
  maxDepth?: number;
  /** 单文件内容上限（缺省 AT_IMPORT_FILE_MAX_CHARS） */
  maxFileChars?: number;
  /** 主目录（缺省 os.homedir()） */
  home?: string;
  /** 导入源文件自身路径（入链防自引用） */
  sourcePath?: string;
}

/** 展开上下文（reader + 上限 + 当前导入链 + 展开预算 + 告警收集） */
interface ExpandCtx {
  reader: (absPath: string) => string | null;
  maxDepth: number;
  maxFileChars: number;
  home: string;
  /** 当前导入祖先链（仅链上文件算环；兄弟分支重复引用可再次展开） */
  chain: string[];
  /** 剩余展开预算（每成功展开一个引用递减；耗尽后引用保留原 token） */
  expansionBudget: { remaining: number };
  warnings: string[];
}

/** 路径解析：~ → 主目录；绝对路径原样；相对以导入文件所在目录为解析起点 */
function resolveImportPath(importPath: string, baseDir: string, home: string): string {
  if (importPath === '~') {
    return path.resolve(home);
  }
  if (importPath.startsWith('~/')) {
    return path.resolve(home, importPath.slice(2));
  }
  if (path.isAbsolute(importPath)) {
    return path.resolve(importPath);
  }
  return path.resolve(baseDir, importPath);
}

/** 展开键归一（win32 大小写不敏感，防同文件不同大小写绕过环路防护） */
function visitedKey(absPath: string): string {
  const norm = path.resolve(absPath).replace(/\\/g, '/');
  return process.platform === 'win32' ? norm.toLowerCase() : norm;
}

/** 环路链路展示：仅保留导入链文件名，便于快速定位 */
function describeCycleChain(chain: readonly string[], target: string): string {
  return [...chain, target].map((item) => path.basename(item)).join(' -> ');
}

/** 展开单条引用：读取 → 超限截断 → 递归展开；返回 null 时保留原 token */
function resolveAndExpandRef(
  refPath: string,
  baseDir: string,
  depth: number,
  ctx: ExpandCtx,
): string | null {
  const abs = resolveImportPath(refPath, baseDir, ctx.home);
  const key = visitedKey(abs);
  // info 环路快速失败：仅当前祖先链命中算环，直接保留原 token 并给出完整链路
  if (ctx.chain.includes(key)) {
    ctx.warnings.push(`@import 环路: ${describeCycleChain(ctx.chain, key)}`);
    return null;
  }
  // info 深度截断：超出上限保留原 token 并告警
  if (depth >= ctx.maxDepth) {
    ctx.warnings.push(`@import 展开深度超限: ${refPath}`);
    return null;
  }
  // info 展开预算封顶：耗尽后引用保留原 token 并告警（防扇出指数膨胀）
  if (ctx.expansionBudget.remaining <= 0) {
    ctx.warnings.push(`@import 展开预算耗尽: ${refPath}`);
    return null;
  }
  const raw = ctx.reader(abs);
  if (raw === null) {
    // info 缺失/不可读：返回 null 由调用方保留原 @path token（不产生占位文案进提示词）
    return null;
  }
  ctx.expansionBudget.remaining -= 1;
  let content = raw;
  if (content.length > ctx.maxFileChars) {
    ctx.warnings.push(`@import 单文件超限截断: ${refPath}`);
    content = `${content.slice(0, ctx.maxFileChars)}\n... (truncated, total ${raw.length} chars)`;
  }
  // info 入链后递归，返回时退链，保证兄弟分支可重复引用同一文件
  ctx.chain.push(key);
  try {
    return expandContent(content, path.dirname(abs), depth + 1, ctx);
  } finally {
    ctx.chain.pop();
  }
}

/** 按行展开文本段引用（无命中行原样返回） */
function expandLineRefs(line: string, baseDir: string, depth: number, ctx: ExpandCtx): string {
  const refs = collectLineRefs(line);
  if (refs.length === 0) {
    return line;
  }
  const parts: string[] = [];
  let cursor = 0;
  for (const ref of refs) {
    parts.push(line.slice(cursor, ref.start));
    const expanded = resolveAndExpandRef(ref.importPath, baseDir, depth, ctx);
    parts.push(expanded ?? line.slice(ref.start, ref.end));
    cursor = ref.end;
  }
  parts.push(line.slice(cursor));
  return parts.join('');
}

/** 递归展开（fence 段整段保留；非 fence 段逐行处理） */
function expandContent(content: string, baseDir: string, depth: number, ctx: ExpandCtx): string {
  return splitFenceSegments(content)
    .map((seg) =>
      seg.fenced
        ? seg.text
        : seg.text
            .split('\n')
            .map((line) => expandLineRefs(line, baseDir, depth, ctx))
            .join('\n'),
    )
    .join('');
}

/**
 * 规则文件内容 @ 引用内联展开：相对路径以 baseDir（导入文件所在目录）为解析起点；
 * 命中则内联目标全文（目标内 @ 继续递归），无引用命中时原文返回
 * @param content 规则文件正文
 * @param baseDir 导入文件所在目录
 * @param reader 文件读取注入（absPath → 内容；null=缺失/不可读）
 * @param options 深度/单文件上限/home/sourcePath 可选项
 * @returns 展开后全文与截断告警
 */
export function expandAtImports(
  content: string,
  baseDir: string,
  reader: (absPath: string) => string | null,
  options: ExpandAtImportsOptions = {},
): { content: string; warnings: string[] } {
  const ctx: ExpandCtx = {
    reader,
    maxDepth: options.maxDepth ?? AT_IMPORT_MAX_DEPTH,
    maxFileChars: options.maxFileChars ?? AT_IMPORT_FILE_MAX_CHARS,
    home: options.home ?? os.homedir(),
    chain: [],
    expansionBudget: { remaining: AT_IMPORT_MAX_EXPANSIONS },
    warnings: [],
  };
  // info 源文件入链（防自引用：导入链回到源文件时按环路快速失败）
  if (options.sourcePath) {
    ctx.chain.push(visitedKey(options.sourcePath));
  }
  if (!content.includes('@')) {
    return { content, warnings: [] };
  }
  return { content: expandContent(content, baseDir, 0, ctx), warnings: ctx.warnings };
}

/** 规则条目宽松形状（结构化最小契约，避免与 prep 模块类型互相依赖） */
export interface AtImportRuleLike {
  /** 规则文件相对路径 */
  relPath: string;
  /** 正文 */
  content: string;
}

/** 规则集展开选项 */
export interface ExpandRuleImportsOptions {
  /** 工作区根（规则 relPath 的解析起点） */
  workspaceRoot: string;
  /** 文件读取注入（缺省内置同步读取） */
  reader?: (absPath: string) => string | null;
}

/**
 * 规则集 @ 引用内联展开（注入前统一执行）：逐条以「工作区根 + 规则自身目录」为解析起点；
 * 无 @ 候选或展开后内容不变的规则原对象透传（输出字节零变化）
 * @param rules 规则条目列表
 * @param options 工作区根与读取注入
 * @returns 展开后的规则列表（保持原序）与截断告警
 */
export function expandRuleImportsForRules<T extends AtImportRuleLike>(
  rules: readonly T[],
  options: ExpandRuleImportsOptions,
): { rules: T[]; warnings: string[] } {
  const reader = options.reader ?? defaultAtImportReader;
  const out: T[] = [];
  const warnings: string[] = [];
  for (const rule of rules) {
    // info 快速路径：无 @ 候选不建展开上下文、原对象透传
    if (!rule.content.includes('@')) {
      out.push(rule);
      continue;
    }
    const absRule = path.resolve(options.workspaceRoot, rule.relPath.replace(/\\/g, '/'));
    const result = expandAtImports(rule.content, path.dirname(absRule), reader, {
      sourcePath: absRule,
    });
    warnings.push(...result.warnings);
    out.push(result.content === rule.content ? rule : { ...rule, content: result.content });
  }
  return { rules: out, warnings };
}
