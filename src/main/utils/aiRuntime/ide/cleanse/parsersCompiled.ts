/**
 * 编译型语言解析器（CL3）
 * Kotlin 编译诊断、Gradle 混合输出（Kotlin + javac）、javac 原生与 Maven 前缀形态。
 */
import { stripAnsiControlSequences } from '../terminal/ansiStripCore';
import type { CleanseDiagnostic, CleanseParserInput } from './cleanseTypes';
import { pushDiagnostic } from './parsersShared';

/** 按行遍历合并后的输出（已剥离 ANSI） */
function forEachLine(input: CleanseParserInput, visit: (line: string) => void): void {
  const text = stripAnsiControlSequences(`${input.stdout}\n${input.stderr}`);
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line) visit(line);
  }
}

/** Kotlin 级别字母归一（e → error，w → warning） */
function kotlinSeverity(level: string): string {
  return level === 'e' ? 'error' : 'warning';
}

/** Kotlin 诊断行：e:/w: file.kt:12:5 msg 或 e:/w: file.kt: (12, 5): msg */
export function parseKotlinLines(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  forEachLine(input, (line) => {
    const colon = /^([ew]):\s*(.+?\.kts?):(\d+):(\d+)\s+(.*)$/.exec(line);
    if (colon) {
      pushDiagnostic(diagnostics, input, {
        file: colon[2],
        line: Number.parseInt(colon[3], 10),
        column: Number.parseInt(colon[4], 10),
        severity: kotlinSeverity(colon[1]),
        message: colon[5],
      });
      return;
    }
    const parenthesized = /^([ew]):\s*(.+?\.kts?):\s*\((\d+),\s*(\d+)\):\s*(.*)$/.exec(line);
    if (!parenthesized) return;
    pushDiagnostic(diagnostics, input, {
      file: parenthesized[2],
      line: Number.parseInt(parenthesized[3], 10),
      column: Number.parseInt(parenthesized[4], 10),
      severity: kotlinSeverity(parenthesized[1]),
      message: parenthesized[5],
    });
  });
  return diagnostics;
}

/** javac 诊断行：file.java:12: error: msg */
function parseJavacPlain(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  forEachLine(input, (line) => {
    const match = /^(.+?\.(?:java|scala)):(\d+):\s*(error|warning):\s*(.*)$/.exec(line);
    if (!match) return;
    pushDiagnostic(diagnostics, input, {
      file: match[1],
      line: Number.parseInt(match[2], 10),
      severity: match[3],
      message: match[4],
    });
  });
  return diagnostics;
}

/** Maven 前缀形态：[ERROR] file.java:[12,5] msg */
function parseMavenPrefixed(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  forEachLine(input, (line) => {
    const match = /^\[(ERROR|WARNING)\]\s+(.+?\.(?:java|scala)):\[(\d+),(\d+)\]\s*(.*)$/.exec(line);
    if (!match) return;
    pushDiagnostic(diagnostics, input, {
      file: match[2],
      line: Number.parseInt(match[3], 10),
      column: Number.parseInt(match[4], 10),
      severity: match[1].toLowerCase(),
      message: match[5],
    });
  });
  return diagnostics;
}

/** javac 诊断（原生 + Maven 前缀两种形态） */
export function parseJavacLines(input: CleanseParserInput): CleanseDiagnostic[] {
  return [...parseJavacPlain(input), ...parseMavenPrefixed(input)];
}

/** Gradle 混合输出：Kotlin 编译诊断 + javac 诊断 */
export function parseGradleLines(input: CleanseParserInput): CleanseDiagnostic[] {
  return [...parseKotlinLines(input), ...parseJavacLines(input)];
}
