// 引入 TypeScript AST 能力
import ts from 'typescript';
// 引入副作用分类相关类型
import type { ClassifiedSideEffect, LoadTimeCall, PanelImportEntry, SideEffectClass, SideEffectSummary } from './types';

// 已接受的全局写入键（Monaco loader 守卫 / I18n Context 热更新单例）
export const ACCEPTED_GLOBAL_WRITE_KEYS = new Set(['__yunaMonacoLoaderConfigured', '__yunaI18nContext']);
// I/O 类副作用（验收要求必须为 0）
const IO_KINDS = new Set(['axios-create', 'axios-interceptor', 'axios-instance-call', 'ipc-invoke', 'ipc-listen', 'ipc-call', 'node-server', 'network-io', 'file-io', 'worker-io', 'websocket-io']);
// 直接判定为已接受的全局副作用
const ACCEPTED_GLOBAL_KINDS = new Set(['theme-register', 'accepted-global-write']);
// defineTheme 参数中的纯函数白名单
const THEME_ARG_CALLEES = new Set(['buildVoidThemeData', 'resolveEditorThemeForAppearance']);
// 顶层风险调用标记（命中但无法判定为 I/O 时落 review）
const RISK_CALLEE = /setupAxios|backendReady|axiosInstance|ipcRenderer|electron|Worker|WebSocket/;

// 判定顶层调用类别（I/O、全局注册、模块初始化与风险调用）
export function detectCallKind(node: ts.CallExpression, callee: string, sourceFile: ts.SourceFile): string | null {
  if (callee === 'iife') return 'iife';
  const text = node.expression.getText(sourceFile).replace(/\s+/g, '');
  if (text.includes('.interceptors.')) return 'axios-interceptor';
  if (/(^|\.)axios\.create$/.test(callee)) return 'axios-create';
  if (/(^|\.)invokeMessage$/.test(callee)) return 'ipc-invoke';
  if (/ipcRenderer\.(once|on|addListener)$/.test(text)) return 'ipc-listen';
  if (/ipcRenderer\./.test(text)) return 'ipc-call';
  if (/nodeServer/i.test(text) || /NodeIPCServerUrl/.test(text)) return 'node-server';
  if (/(^|\.)fetch$/.test(callee)) return 'network-io';
  if (/^axiosInstance\./.test(callee)) return 'axios-instance-call';
  if (/(^|\.)(Worker|WebSocket)$/.test(callee)) return 'worker-io';
  if (/(^|\.)(readFileSync|writeFileSync|readFile|writeFile|createReadStream|createWriteStream)$/.test(callee)) return 'file-io';
  if (/^(install|setup|init|register|configure|ensure|wait)[A-Z]/.test(callee)) return 'module-init';
  if (/(^|\.)(once|on|register|addListener|addEventListener)$/.test(callee)) return 'global-register';
  if (/(^|\.)config$/.test(callee)) return 'library-config';
  if (/(^|\.)defineTheme$/.test(callee)) return 'theme-register';
  if (/Object\.assign\(\s*(globalThis|window|self)/.test(node.getText(sourceFile))) return 'global-assign';
  if (RISK_CALLEE.test(callee) || RISK_CALLEE.test(text)) return 'risk-call';
  return null;
}

// 判定顶层 new 表达式类别（Worker / WebSocket / 风险构造）
export function detectNewKind(node: ts.NewExpression, sourceFile: ts.SourceFile): string | null {
  const type = node.expression.getText(sourceFile).replace(/\s+/g, '');
  if (/^(globalThis\.)?Worker$/.test(type)) return 'worker-io';
  if (/^(globalThis\.)?WebSocket$/.test(type)) return 'websocket-io';
  if (RISK_CALLEE.test(type)) return 'risk-call';
  return null;
}

// 取同文件中指定行的全部加载期调用
function callsAtLine(calls: LoadTimeCall[], line: number): LoadTimeCall[] {
  return calls.filter((call) => call.line === line);
}

// 为副作用挑选同行 callee（嵌套调用取最后一个）
function pickCallee(calls: LoadTimeCall[], kind: string, line: number): string | null {
  const matches = callsAtLine(calls, line);
  if (matches.length === 0) return null;
  const call = kind === 'nested-call' ? matches[matches.length - 1] : matches[0];
  return call?.callee ?? null;
}

// 按类别、callee 与同行类型判定副作用分类；返回 null 表示并非独立副作用
function classifyEffect(kind: string, callee: string | null, lineKinds: Set<string>): SideEffectClass | null {
  if (kind === 'nested-call') {
    if (!lineKinds.has('theme-register')) return 'review';
    return THEME_ARG_CALLEES.has(callee ?? '') ? null : 'review';
  }
  if (IO_KINDS.has(kind)) return 'io';
  if (kind === 'library-config') return /(^|\.)loader\.config$/.test(callee ?? '') ? 'accepted-global' : 'review';
  if (kind === 'module-init') return callee === 'installMonacoEnvironment' ? 'accepted-global' : 'review';
  if (ACCEPTED_GLOBAL_KINDS.has(kind)) return 'accepted-global';
  return 'review';
}

// 汇总闭包内全部真实副作用的分类结果
export function summarizeSideEffects(details: PanelImportEntry[]): SideEffectSummary {
  // 分类累加器
  const summary: SideEffectSummary = { io: [], acceptedGlobal: [], review: [] };
  for (const detail of details) {
    // 同行副作用类型集合，用于识别 defineTheme 的参数嵌套调用
    const lineKinds = new Map<number, Set<string>>();
    for (const effect of detail.realSideEffects) {
      const kinds = lineKinds.get(effect.line) ?? new Set<string>();
      kinds.add(effect.kind);
      lineKinds.set(effect.line, kinds);
    }
    for (const effect of detail.realSideEffects) {
      const callee = pickCallee(detail.loadTimeCalls, effect.kind, effect.line);
      const effectClass = classifyEffect(effect.kind, callee, lineKinds.get(effect.line) ?? new Set<string>());
      if (!effectClass) continue;
      const item: ClassifiedSideEffect = { file: detail.file, line: effect.line, kind: effect.kind, callee, effectClass };
      if (effectClass === 'io') summary.io.push(item);
      else if (effectClass === 'accepted-global') summary.acceptedGlobal.push(item);
      else summary.review.push(item);
    }
  }
  return summary;
}
