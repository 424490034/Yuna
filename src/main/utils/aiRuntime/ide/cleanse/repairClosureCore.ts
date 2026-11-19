/**
 * repairClosureCore — CL4 修复闭环定位约束
 * 只有文件与正整数行号齐备的诊断才能进入修复派发；不可定位诊断单独保留，
 * 报告层按「跳过」呈现，避免让子代理在无行号上下文里盲改。
 */
import { diagnosticKey, type CleanseDiagnostic } from './types';

/** 可修复诊断拆分结果 */
export interface CleanseLocatablePartition {
  /** 可定位到行、可进入修复派发的诊断 */
  locatable: CleanseDiagnostic[];
  /** 缺文件或行号而无法定位的诊断 */
  unlocatable: CleanseDiagnostic[];
}

/**
 * 判断诊断是否可定位到行（文件非空 + 正整数行号）
 *
 * @param diagnostic 诊断
 * @returns 是否可定位
 */
export function isDiagnosticLocatable(diagnostic: CleanseDiagnostic): boolean {
  const file = diagnostic.file?.trim() ?? '';
  const line = diagnostic.line;
  return file.length > 0 && typeof line === 'number' && Number.isInteger(line) && line > 0;
}

/**
 * 拆分可修复与不可定位诊断（按诊断唯一键去重，保持首次出现顺序）
 *
 * @param diagnostics 诊断集合
 * @returns 可定位与不可定位两组
 */
export function partitionLocatableDiagnostics(
  diagnostics: readonly CleanseDiagnostic[],
): CleanseLocatablePartition {
  const seen = new Set<string>();
  const locatable: CleanseDiagnostic[] = [];
  const unlocatable: CleanseDiagnostic[] = [];
  for (const diagnostic of diagnostics) {
    const key = diagnosticKey(diagnostic);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isDiagnosticLocatable(diagnostic)) {
      locatable.push(diagnostic);
    } else {
      unlocatable.push(diagnostic);
    }
  }
  return { locatable, unlocatable };
}
