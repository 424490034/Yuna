/**
 * workspaceLspStackB — workspaceRpc LSP 遗留路由（栈 B 接管）的契约换算层。
 *
 * 自研 TS worker（栈 A）删除后，workspace:lsp:diagnostics/definition/hover 三路由改由
 * 通用 LSP（栈 B LspLanguageService）承接；本模块把栈 B 的协议形状换算回遗留响应契约
 * （1 起始行列、workspace 相对路径），渲染层调用方零感知。
 */
import path from 'node:path';

import type {
  Diagnostic,
  DocumentSymbol,
  Location,
  LocationLink,
  SymbolInformation,
  SymbolKind,
} from 'vscode-languageserver-protocol';

import { toMonacoLocations } from '../../../aiRuntime/ide/lsp/lspResultMapping';

/** 遗留诊断形状（栈 A 原响应契约：1 起始行列） */
export interface LegacyLspDiagnostic {
  /** 1 起始行号 */
  line: number;
  /** 1 起始列号 */
  character: number;
  /** 诊断消息 */
  message: string;
  /** 严重级别 */
  severity: 'error' | 'warning' | 'information';
  /** 诊断码 */
  code?: number | string;
}

/** 遗留位置形状（栈 A 原响应契约：相对路径 + 1 起始行列） */
export interface LegacyLspLocation {
  /** 工作区相对路径（根外为绝对路径） */
  path: string;
  /** 1 起始行号 */
  line: number;
  /** 1 起始列号 */
  character: number;
}

/** 遗留悬停形状（栈 A 原响应契约） */
export interface LegacyLspHover {
  /** 类型/符号展示文本 */
  display: string;
  /** 文档注释 */
  documentation: string;
}

/** vscode 诊断 severity（1=Error 2=Warning 3=Information 4=Hint）→ 遗留字符串 */
function severityToLegacy(severity: number | undefined): LegacyLspDiagnostic['severity'] {
  if (severity === 1) return 'error';
  if (severity === 2) return 'warning';
  return 'information';
}

/** vscode 诊断（0 起始）→ 遗留诊断（1 起始）；message 按文本取值（MarkupContent 取 value） */
export function toLegacyDiagnostics(diags: Diagnostic[]): LegacyLspDiagnostic[] {
  return (diags ?? []).map((diag) => {
    const rawMessage: unknown = diag.message;
    const message =
      typeof rawMessage === 'string'
        ? rawMessage
        : typeof (rawMessage as { value?: unknown })?.value === 'string'
          ? (rawMessage as { value: string }).value
          : '';
    const legacy: LegacyLspDiagnostic = {
      line: diag.range.start.line + 1,
      character: diag.range.start.character + 1,
      message,
      severity: severityToLegacy(diag.severity),
    };
    if (diag.code !== undefined && diag.code !== null) {
      legacy.code = diag.code as number | string;
    }
    return legacy;
  });
}

/** URI → 本地绝对路径（非 file:// URI 原样返回） */
function uriToAbsPath(uri: string): string {
  if (!uri.startsWith('file://')) return uri;
  let rest = uri.slice('file://'.length);
  // info 去除 authority（Windows file:///D:/ 形态）；百分号解码
  rest = rest.replace(/^\/[A-Za-z]:/, (match) => match.slice(1));
  try {
    rest = decodeURIComponent(rest);
  } catch {
    /* info 非法编码原样保留 */
  }
  return rest;
}

/** 绝对路径 → 契约路径：根内转相对（POSIX），根外保留绝对（跨根跳转） */
function toContractPath(absPath: string, absRoot: string): string {
  const normalizedRoot = path.resolve(absRoot);
  const normalizedPath = path.resolve(absPath);
  const relative = path.relative(normalizedRoot, normalizedPath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return absPath.replace(/\\/g, '/');
  }
  return relative.replace(/\\/g, '/');
}

/** 栈 B 查询结果（unknown 窄化为 Location/LocationLink 形状）→ 遗留位置列表 */
export function toLegacyLocations(
  result: unknown,
  absRoot: string,
  queriedFilePath: string,
): LegacyLspLocation[] {
  if (!result) return [];
  const monaco = toMonacoLocations(result as Location | Location[] | LocationLink[] | null);
  const sourceUri = queriedFilePath.replace(/\\/g, '/');
  return monaco.map((location) => {
    // info Monaco location.uri 即目标文件；栈 B 结果已带 uri 字段（toMonacoLocations 原样保留）
    const absPath = uriToAbsPath((location as { uri?: string }).uri ?? sourceUri);
    return {
      path: toContractPath(absPath, absRoot),
      line: location.range.startLineNumber,
      character: location.range.startColumn,
    };
  });
}

/** 遗留文件内符号形状（面包屑符号段契约） */
export interface LegacyDocumentSymbol {
  /** 符号名 */
  name: string;
  /** 1 起始定义行号 */
  line: number;
  /** 符号种类 */
  kind: string;
  /** 外层容器符号名（嵌套成员） */
  container?: string;
}

/** vscode SymbolKind 数字 → 面包屑种类名 */
function symbolKindName(kind: SymbolKind | undefined): string {
  switch (kind) {
    case 2:
      return 'module';
    case 3:
      return 'namespace';
    case 4:
      return 'package';
    case 5:
      return 'class';
    case 6:
      return 'method';
    case 7:
      return 'property';
    case 8:
      return 'field';
    case 9:
      return 'constructor';
    case 10:
      return 'enum';
    case 11:
      return 'interface';
    case 12:
      return 'function';
    case 13:
      return 'variable';
    case 14:
      return 'constant';
    case 22:
      return 'enumMember';
    case 23:
      return 'struct';
    case 24:
      return 'event';
    case 26:
      return 'typeParameter';
    default:
      return 'symbol';
  }
}

/** 栈 B documentSymbol 结果（DocumentSymbol[] / SymbolInformation[]）→ 遗留扁平符号列表 */
export function toLegacyDocumentSymbols(result: unknown): LegacyDocumentSymbol[] {
  if (!Array.isArray(result)) return [];
  const out: LegacyDocumentSymbol[] = [];
  // info 深度优先展开 DocumentSymbol 树，子符号记录直接父级名作为容器
  const walk = (node: DocumentSymbol, container?: string): void => {
    const line = node.selectionRange?.start?.line ?? node.range?.start?.line ?? 0;
    out.push({
      name: node.name,
      line: line + 1,
      kind: symbolKindName(node.kind),
      ...(container ? { container } : {}),
    });
    for (const child of node.children ?? []) {
      walk(child, node.name);
    }
  };
  for (const entry of result) {
    if (!entry || typeof entry !== 'object') continue;
    if ('location' in entry) {
      const info = entry as SymbolInformation;
      out.push({
        name: info.name,
        line: info.location.range.start.line + 1,
        kind: symbolKindName(info.kind),
        ...(info.containerName ? { container: info.containerName } : {}),
      });
      continue;
    }
    walk(entry as DocumentSymbol);
  }
  return out;
}

/** 栈 B 悬停（Monaco markdown）→ 遗留悬停（display/documentation 拆分） */
export function toLegacyHover(result: unknown): LegacyLspHover | null {
  if (!result) return null;
  const hover = result as { contents?: { value?: string } | string };
  const rawContents = hover.contents;
  const value = typeof rawContents === 'string' ? rawContents : (rawContents?.value ?? '');
  if (!value) return null;
  return { display: value, documentation: '' };
}
