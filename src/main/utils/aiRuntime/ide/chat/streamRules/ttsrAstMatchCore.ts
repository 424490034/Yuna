/**
 * 结构模式匹配核心
 *
 * 使用 TypeScript 语法树做 AST 级匹配：支持 `$NAME` 单节点元变量、
 * `$_` 匿名单节点与 `$$$NAME`/`$$$` 多节点元变量；不按文本字面量比对。
 */
import type * as ts from 'typescript';
import type { TtsrAstMatchInput } from './ttsrRuleTypes';

/** TypeScript 模块运行时接口 */
export type TsApi = typeof import('typescript');

/** 匹配过程中的元变量绑定 */
type Bindings = Map<string, string>;

/** 解析器忽略的非结构字段 */
const IGNORED_KEYS: ReadonlySet<string> = new Set([
  'parent', 'pos', 'end', 'kind', 'flags', 'jsDoc', '_children', 'symbol', 'locals',
  'nextContainer', 'transformFlags', 'modifierFlagsCache', 'emitNode', 'id',
]);

/** 判断标识符是否为单节点元变量 */
function singleMetaName(text: string): string | undefined {
  return /^\$[A-Za-z_][A-Za-z0-9_]*$/.test(text) ? text : undefined;
}

/** 判断标识符是否为多节点元变量 */
function restMetaName(text: string): string | undefined {
  return /^\$\$\$[A-Za-z_][A-Za-z0-9_]*$/.test(text) ? text : undefined;
}

/** 取节点源码文本（用于绑定比较） */
function nodeText(node: ts.Node, source: ts.SourceFile): string {
  return node.getText(source).replace(/\s+/g, ' ');
}

/** 判断未知值是否为语法树节点（ts.Node 无运行时构造器） */
function isNode(value: unknown): value is ts.Node {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as { kind?: unknown; pos?: unknown; end?: unknown };
  return typeof record.kind === 'number' && typeof record.pos === 'number' && typeof record.end === 'number';
}

/** 匹配单节点 */
function matchNode(
  api: TsApi,
  pattern: ts.Node,
  candidate: ts.Node,
  source: ts.SourceFile,
  bindings: Bindings,
): boolean {
  if (api.isIdentifier(pattern)) {
    const meta = singleMetaName(pattern.text);
    if (meta) {
      if (meta === '$_') {
        return true;
      }
      const text = nodeText(candidate, source);
      const existing = bindings.get(meta);
      if (existing !== undefined) {
        return existing === text;
      }
      bindings.set(meta, text);
      return true;
    }
  }
  if (pattern.kind !== candidate.kind) {
    return false;
  }
  if (api.isIdentifier(pattern)) {
    return pattern.text === (candidate as ts.Identifier).text;
  }
  const patternRecord = pattern as unknown as Record<string, unknown>;
  const candidateRecord = candidate as unknown as Record<string, unknown>;
  for (const key of Object.keys(patternRecord)) {
    if (IGNORED_KEYS.has(key) || !(key in candidateRecord)) {
      if (!IGNORED_KEYS.has(key)) return false;
      continue;
    }
    const patternValue = patternRecord[key];
    const candidateValue = candidateRecord[key];
    if (Array.isArray(patternValue)) {
      if (!Array.isArray(candidateValue) || !matchList(api, patternValue, candidateValue, source, bindings)) {
        return false;
      }
      continue;
    }
    if (isNode(patternValue)) {
      if (!isNode(candidateValue) || !matchNode(api, patternValue, candidateValue, source, bindings)) {
        return false;
      }
      continue;
    }
    if (patternValue === undefined || candidateValue === undefined) {
      if (patternValue !== candidateValue) return false;
      continue;
    }
    if (typeof patternValue === 'object') continue;
    if (patternValue !== candidateValue) return false;
  }
  return true;
}

/** 匹配节点列表（`$$$` 可吞零到多个节点） */
function matchList(
  api: TsApi,
  patterns: readonly unknown[],
  candidates: readonly unknown[],
  source: ts.SourceFile,
  bindings: Bindings,
): boolean {
  if (patterns.length === 0) {
    return candidates.length === 0;
  }
  const [first, ...rest] = patterns;
  if (isNode(first) && api.isIdentifier(first)) {
    const restName = restMetaName(first.text);
    if (restName) {
      for (let index = 0; index <= candidates.length; index += 1) {
        const next = new Map(bindings);
        next.set(
          restName,
          candidates
            .slice(0, index)
            .map((item) => (isNode(item) ? nodeText(item, source) : ''))
            .join('\u0000'),
        );
        if (matchList(api, rest, candidates.slice(index), source, next)) {
          bindings.clear();
          for (const [key, value] of next) bindings.set(key, value);
          return true;
        }
      }
      return false;
    }
    if (first.text === '$$$') {
      for (let index = 0; index <= candidates.length; index += 1) {
        if (matchList(api, rest, candidates.slice(index), source, new Map(bindings))) {
          return true;
        }
      }
      return false;
    }
  }
  if (candidates.length === 0 || !isNode(first) || !isNode(candidates[0])) {
    return false;
  }
  const next = new Map(bindings);
  if (!matchNode(api, first, candidates[0], source, next)) {
    return false;
  }
  if (!matchList(api, rest, candidates.slice(1), source, next)) {
    return false;
  }
  bindings.clear();
  for (const [key, value] of next) bindings.set(key, value);
  return true;
}

/** 按扩展名推断脚本类型 */
function scriptKindOf(api: TsApi, filePath?: string): ts.ScriptKind {
  const lower = filePath?.toLowerCase() ?? '';
  if (lower.endsWith('.tsx')) return api.ScriptKind.TSX;
  if (lower.endsWith('.jsx')) return api.ScriptKind.JSX;
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return api.ScriptKind.JS;
  return api.ScriptKind.TS;
}

/** 读取语法诊断（parseDiagnostics 不在公开类型中） */
function hasParseErrors(source: ts.SourceFile): boolean {
  const diagnostics = (source as unknown as { parseDiagnostics?: readonly unknown[] }).parseDiagnostics;
  return Array.isArray(diagnostics) && diagnostics.length > 0;
}

/** 把模式解析为单个可比较节点 */
function parsePattern(
  api: TsApi,
  pattern: string,
  kind: ts.ScriptKind,
): { node: ts.Node } | undefined {
  const source = api.createSourceFile('__ttsr_pattern__.ts', pattern, api.ScriptTarget.Latest, true, kind);
  if (hasParseErrors(source) || source.statements.length === 0) {
    return undefined;
  }
  const first = source.statements[0];
  if (source.statements.length === 1 && api.isExpressionStatement(first)) {
    return { node: first.expression };
  }
  return { node: first };
}

/** 在源码语法树中查找首个命中 */
function walkForMatch(
  api: TsApi,
  node: ts.Node,
  pattern: ts.Node,
  source: ts.SourceFile,
): boolean {
  if (matchNode(api, pattern, node, source, new Map())) {
    return true;
  }
  let matched = false;
  api.forEachChild(node, (child) => {
    if (matched) return;
    if (walkForMatch(api, child, pattern, source)) matched = true;
  });
  return matched;
}

/**
 * 用给定 TypeScript 运行时判断快照是否命中任一结构模式
 * @param api TypeScript 模块
 * @param input 快照、模式与文件路径
 * @returns 是否命中
 */
export function matchTtsrAstWithTypes(api: TsApi, input: TtsrAstMatchInput): boolean {
  if (input.patterns.length === 0 || input.snapshot.trim().length === 0) {
    return false;
  }
  const kind = scriptKindOf(api, input.filePath);
  const source = api.createSourceFile('__ttsr_snapshot__.ts', input.snapshot, api.ScriptTarget.Latest, true, kind);
  if (hasParseErrors(source)) {
    return false;
  }
  for (const pattern of input.patterns) {
    const parsed = parsePattern(api, pattern, kind);
    if (parsed && walkForMatch(api, source, parsed.node, source)) {
      return true;
    }
  }
  return false;
}
