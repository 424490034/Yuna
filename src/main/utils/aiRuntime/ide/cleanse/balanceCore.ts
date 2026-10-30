/**
 * balanceCore — 修复负载划分纯核心
 * 诊断按文件聚类成组（同文件永不跨批），组装箱进批次（诊断数/字节量双上限），并计算并发度
 */
import {
  diagnosticKey,
  type CleanseBalanceOptions,
  type CleanseDiagnostic,
  type CleanseFileIssues,
  type CleanseRepairBatch,
} from './types';

/** 严重度权重表（error 最重，info 最轻） */
const SEVERITY_WEIGHT: Record<CleanseDiagnostic['severity'], number> = {
  error: 5,
  warning: 3,
  info: 1,
};

/** 批次装箱缺省参数（保守值，防单批过大拖垮子代理上下文） */
const DEFAULT_MAX_DIAGNOSTICS_PER_BATCH = 10;
/** 批次字节缺省上限（估算值，超过说明消息体过巨） */
const DEFAULT_MAX_BYTES_PER_BATCH = 32_000;
/** 派发并发缺省上限（过高压垮机器与模型限流） */
const DEFAULT_MAX_CONCURRENCY = 3;

/** 常见扩展名 → 语言映射表（推断失败返回空串） */
const EXTENSION_LANGUAGE: Readonly<Record<string, string>> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  rs: 'rust',
  py: 'python',
  go: 'go',
  java: 'java',
  kt: 'kotlin',
  rb: 'ruby',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  swift: 'swift',
  php: 'php',
  vue: 'vue',
  svelte: 'svelte',
  css: 'css',
  scss: 'scss',
  less: 'less',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  md: 'markdown',
};

/** 单条诊断修复负担权重：严重度加权，缺行号/缺规则加码（缺上下文的更难修） */
export function diagnosticWeight(diagnostic: CleanseDiagnostic): number {
  let weight = SEVERITY_WEIGHT[diagnostic.severity];
  if (diagnostic.line === undefined) {
    weight += 2;
  }
  if (!diagnostic.rule) {
    weight += 1;
  }
  if (!diagnostic.suggestion) {
    weight += 1;
  }
  return weight;
}

/** 单条诊断字节估算量（消息 + 建议 + 定位信息长度求和） */
export function estimateDiagnosticBytes(diagnostic: CleanseDiagnostic): number {
  const base = `${diagnostic.checker}\u0000${diagnostic.file ?? ''}\u0000${diagnostic.line ?? 0}\u0000${diagnostic.rule ?? ''}\u0000${diagnostic.message}`;
  return base.length + (diagnostic.suggestion?.length ?? 0);
}

/** 诊断组内排序：行号升序 → 列号升序 → 规则名 → 消息（稳定可复现） */
function compareDiagnostics(left: CleanseDiagnostic, right: CleanseDiagnostic): number {
  return (
    (left.line ?? 0) - (right.line ?? 0) ||
    (left.column ?? 0) - (right.column ?? 0) ||
    (left.rule ?? '').localeCompare(right.rule ?? '') ||
    left.message.localeCompare(right.message)
  );
}

/** 诊断按文件聚类（无文件的项目级诊断归入同一组），组按权重降序排列 */
export function groupDiagnosticsByFile(diagnostics: readonly CleanseDiagnostic[]): CleanseFileIssues[] {
  const groups = new Map<string, CleanseDiagnostic[]>();
  for (const diagnostic of diagnostics) {
    const key = diagnostic.file ?? '';
    const existing = groups.get(key);
    if (existing) {
      existing.push(diagnostic);
    } else {
      groups.set(key, [diagnostic]);
    }
  }
  return [...groups.entries()]
    .map(([file, entries]) => ({
      file: file || undefined,
      diagnostics: entries.sort(compareDiagnostics),
      weight: entries.reduce((sum, diagnostic) => sum + diagnosticWeight(diagnostic), 0),
    }))
    .sort((left, right) => right.weight - left.weight || (left.file ?? '').localeCompare(right.file ?? ''));
}

/** 按扩展名推断语言（大小写不敏感；无文件或未知扩展名返回空串） */
export function inferLanguageFromPath(file: string | undefined): string {
  if (!file) {
    return '';
  }
  const dot = file.lastIndexOf('.');
  if (dot < 0 || dot === file.length - 1) {
    return '';
  }
  return EXTENSION_LANGUAGE[file.slice(dot + 1).toLowerCase()] ?? '';
}

/** 收集诊断涉及的语言集合（显式 language 字段优先，否则按扩展名推断；去重保序） */
export function collectLanguages(diagnostics: readonly CleanseDiagnostic[]): string[] {
  const languages: string[] = [];
  for (const diagnostic of diagnostics) {
    const language = diagnostic.language ?? inferLanguageFromPath(diagnostic.file);
    if (language && !languages.includes(language)) {
      languages.push(language);
    }
  }
  return languages;
}

/** 批次装箱参数解析（缺省值兜底，非法输入回退缺省） */
function resolveBalanceOptions(options: CleanseBalanceOptions = {}): {
  maxDiagnostics: number;
  maxBytes: number;
  maxConcurrency: number;
} {
  const maxDiagnostics = Math.max(1, Math.floor(options.maxDiagnosticsPerBatch ?? DEFAULT_MAX_DIAGNOSTICS_PER_BATCH));
  const maxBytes = Math.max(1, Math.floor(options.maxBytesPerBatch ?? DEFAULT_MAX_BYTES_PER_BATCH));
  const maxConcurrency = Math.max(1, Math.floor(options.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY));
  return { maxDiagnostics, maxBytes, maxConcurrency };
}

/** 并发度计算：批次数与并发上限取较小值，至少为 1（空批次也返回 1 便于调用方统一处理） */
export function calcConcurrency(batchCount: number, maxConcurrency: number): number {
  if (batchCount <= 0) {
    return 1;
  }
  return Math.max(1, Math.min(batchCount, Math.max(1, maxConcurrency)));
}

/**
 * 修复负载划分主入口：诊断聚类成文件组后装箱进批次
 * 装箱约束：诊断数上限 + 字节量上限；同文件组超限时整组独占一批（不跨批）
 * @param diagnostics 全量诊断（不修改入参）
 * @param options 装箱参数（缺省保守值）
 */
export function planBatches(diagnostics: readonly CleanseDiagnostic[], options: CleanseBalanceOptions = {}): CleanseRepairBatch[] {
  if (diagnostics.length === 0) {
    return [];
  }
  const { maxDiagnostics, maxBytes } = resolveBalanceOptions(options);
  const groups = groupDiagnosticsByFile(diagnostics);
  const batches: CleanseRepairBatch[] = [];
  let pendingGroups = groups;
  while (pendingGroups.length > 0) {
    let diagnosticCount = 0;
    let bytes = 0;
    const batchGroups: CleanseFileIssues[] = [];
    const batchDiagnostics: CleanseDiagnostic[] = [];
    for (const group of pendingGroups) {
      const groupCount = group.diagnostics.length;
      const groupBytes = group.diagnostics.reduce((sum, diagnostic) => sum + estimateDiagnosticBytes(diagnostic), 0);
      const canFit = batchGroups.length === 0 || (diagnosticCount + groupCount <= maxDiagnostics && bytes + groupBytes <= maxBytes);
      if (!canFit) {
        break;
      }
      batchGroups.push(group);
      batchDiagnostics.push(...group.diagnostics);
      diagnosticCount += groupCount;
      bytes += groupBytes;
    }
    const consumed = new Set(batchGroups.map((group) => group.file ?? ''));
    pendingGroups = pendingGroups.filter((group) => !consumed.has(group.file ?? ''));
    batches.push({
      index: batches.length,
      groups: batchGroups,
      diagnostics: batchDiagnostics,
      diagnosticCount,
      bytes,
      weight: batchDiagnostics.reduce((sum, diagnostic) => sum + diagnosticWeight(diagnostic), 0),
    });
  }
  return batches;
}

/** 导出去重键供账目模块复用（转发 types 中的纯函数） */
export { diagnosticKey };
