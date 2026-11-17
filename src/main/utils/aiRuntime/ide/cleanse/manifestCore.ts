/**
 * 结构化清单与文本双通道（CL3）
 * 检查器结果收敛为可 JSON 序列化的清单（结构化通道），
 * 同时渲染为可回看的文本（文本通道）；检查器异常收敛为可诊断条目。
 */
import { stripAnsiControlSequences } from '../terminal/ansiStripCore';
import { describeSkippedCheckers } from './cleanseSessionTextCore';
import type { CleanseSkippedChecker } from './cleanseTypes';
import type { CleanseDiagnostic } from './types';

/** 单次检查器运行结果（清单条目） */
export interface CleanseCheckResult {
  /** 发现结果 id */
  id: string;
  /** 展示名 */
  label: string;
  /** 语言显示名 */
  language: string;
  /** 相对项目根的工作目录 */
  root: string;
  /** 展示命令 */
  command: string;
  /** 退出码（启动失败为 null） */
  exitCode: number | null;
  /** 本次检查解析出的诊断 */
  diagnostics: CleanseDiagnostic[];
  /** 启动/执行失败原因 */
  error?: string;
}

/** 结构化检查清单（事件通道与状态查询直接消费） */
export interface CleanseManifest {
  /** 清单标识 */
  schema: 'cleanse-manifest';
  /** 清单版本 */
  schemaVersion: 1;
  /** 生成时间戳 */
  generatedAt: number;
  /** 检查器执行结果 */
  checks: CleanseCheckResult[];
  /** 缺失检查器清单 */
  skipped: CleanseSkippedChecker[];
  /** 当前待处理诊断（首轮收集或最终残留） */
  diagnostics: CleanseDiagnostic[];
}

/** 清单构建入参 */
export interface BuildCleanseManifestInput {
  /** 检查器执行结果 */
  checks: readonly CleanseCheckResult[];
  /** 缺失检查器清单 */
  skipped: readonly CleanseSkippedChecker[];
  /** 待处理诊断 */
  diagnostics: readonly CleanseDiagnostic[];
}

/**
 * 构建结构化清单
 *
 * @param input 检查器结果、缺失清单与诊断
 * @returns 可序列化清单
 */
export function buildCleanseManifest(input: BuildCleanseManifestInput): CleanseManifest {
  return {
    schema: 'cleanse-manifest',
    schemaVersion: 1,
    generatedAt: Date.now(),
    checks: input.checks.map(check => ({ ...check, diagnostics: [...check.diagnostics] })),
    skipped: [...input.skipped],
    diagnostics: [...input.diagnostics],
  };
}

/** 单检查器状态文本（退出码/诊断数/错误原因） */
function formatCheckLine(check: CleanseCheckResult): string {
  const status = check.exitCode === 0 ? '通过' : `退出码 ${check.exitCode ?? '启动失败'}`;
  const error = check.error ? `；${check.error}` : '';
  return `- ${check.label}（${check.language}）：${status}，诊断 ${check.diagnostics.length} 项${error}`;
}

/**
 * 文本通道：清单渲染为可回看文本
 *
 * @param manifest 结构化清单
 * @returns 文本
 */
export function formatCleanseManifestText(manifest: CleanseManifest): string {
  const lines = ['检查器清单（cleanse-manifest v1）', ...manifest.checks.map(formatCheckLine)];
  lines.push(...describeSkippedCheckers(manifest.skipped));
  if (manifest.diagnostics.length > 0) {
    lines.push('待处理诊断：');
    for (const diagnostic of manifest.diagnostics.slice(0, 20)) {
      const location = diagnostic.file ? `${diagnostic.file}${diagnostic.line ? `:${diagnostic.line}` : ''}` : '<project>';
      lines.push(`- ${location} ${diagnostic.rule ?? diagnostic.checker}: ${diagnostic.message}`);
    }
  }
  return lines.join('\n');
}

/** 检查器失败诊断入参 */
export interface CheckerFailureInput {
  /** 检查器展示名 */
  checker: string;
  /** 退出码（启动失败为 null） */
  exitCode: number | null;
  /** 输出或错误原文 */
  output: string;
}

/**
 * 检查器失败诊断：无可结构化输出时保证失败原因可定位
 *
 * @param input 检查器名、退出码与输出
 * @returns error 级诊断
 */
export function checkerFailureDiagnostic(input: CheckerFailureInput): CleanseDiagnostic {
  const output = stripAnsiControlSequences(input.output).trim();
  const head = input.exitCode === null ? '启动失败' : `退出码 ${input.exitCode}`;
  const suffix = output ? `：${output.slice(0, 4000)}` : '';
  return {
    checker: input.checker,
    rule: 'checker-failure',
    severity: 'error',
    message: `${input.checker} ${head}${suffix}`,
  };
}
