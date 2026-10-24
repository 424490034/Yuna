/**
 * workspaceLspStackB — workspaceRpc LSP 遗留路由（栈 B 接管）的契约换算层。
 *
 * 自研 TS worker（栈 A）删除后，workspace:lsp:diagnostics/definition/hover 三路由改由
 * 通用 LSP（栈 B LspLanguageService）承接；本模块把栈 B 的协议形状换算回遗留响应契约
 * （1 起始行列、workspace 相对路径），渲染层调用方零感知。
 */
import path from 'node:path';

import type { Diagnostic, Location, LocationLink } from 'vscode-languageserver-protocol';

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
  return rest.replace(/\//g, path.sep) === rest ? rest : rest;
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

/** 栈 B 悬停（Monaco markdown）→ 遗留悬停（display/documentation 拆分） */
export function toLegacyHover(result: unknown): LegacyLspHover | null {
  if (!result) return null;
  const hover = result as { contents?: { value?: string } | string };
  const rawContents = hover.contents;
  const value = typeof rawContents === 'string' ? rawContents : (rawContents?.value ?? '');
  if (!value) return null;
  return { display: value, documentation: '' };
}
