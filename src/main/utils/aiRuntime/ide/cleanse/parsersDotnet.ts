/**
 * .NET 与 clang-tidy 解析器（CL3）
 * MSBuild 诊断行（含工程后缀）与 clang-tidy 检查项名，统一收敛为诊断结构。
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

/** MSBuild 诊断：file(line,col): error CSxxxx: msg [工程文件] */
export function parseDotnetLines(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  forEachLine(input, (line) => {
    const match = /^(.+?)\((\d+),(\d+)\):\s*(error|warning)\s+([A-Za-z]+\d+):\s*(.*)$/.exec(line);
    if (!match) return;
    // info 行尾方括号是工程文件归属，不属于消息正文
    const message = match[6].replace(/\s+\[[^\]]*\]$/, '');
    pushDiagnostic(diagnostics, input, {
      file: match[1],
      line: Number.parseInt(match[2], 10),
      column: Number.parseInt(match[3], 10),
      rule: match[5],
      severity: match[4],
      message,
    });
  });
  return diagnostics;
}

/** clang-tidy 备注级别 → info，其余保持原词 */
function clangSeverity(level: string): string {
  return level === 'note' || level === 'remark' ? 'info' : level;
}

/** clang-tidy 诊断：file:line:col: warning: msg [check-name] */
export function parseClangTidyLines(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  forEachLine(input, (line) => {
    const match = /^(.+?):(\d+):(\d+):\s*(error|warning|note|remark):\s*(.*)$/.exec(line);
    if (!match) return;
    // info 行尾方括号是检查项名（规则），不进入消息正文
    const bracket = /\s+\[([^\]]+)\]$/.exec(match[5]);
    const message = bracket ? match[5].slice(0, bracket.index) : match[5];
    pushDiagnostic(diagnostics, input, {
      file: match[1],
      line: Number.parseInt(match[2], 10),
      column: Number.parseInt(match[3], 10),
      rule: bracket?.[1],
      severity: clangSeverity(match[4]),
      message,
    });
  });
  return diagnostics;
}
