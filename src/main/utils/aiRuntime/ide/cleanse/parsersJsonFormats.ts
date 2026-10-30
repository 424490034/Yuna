/**
 * JSON 结构族解析器（AG2）
 * clippy / cargo-test / go vet / golangci / ruff 输出 → 统一诊断构造。
 * 共享构造与工具函数由 parsersShared 导入。
 */
import { type CleanseDiagnostic, type CleanseParserInput } from './cleanseTypes';
import { stripAnsiControlSequences } from '../terminal/ansiStripCore';
import {
  parseJsonValues,
  toRecord,
  toArray,
  stringField,
  numberField,
  nestedRecord,
  pushDiagnostic,
  parseGoPosition,
} from './parsersShared';

/** Cargo clippy JSON：reason=compiler-message 消息体，取主 span 定位 */
export function parseRustClippy(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  for (const value of parseJsonValues(input.stdout)) {
    const envelope = toRecord(value);
    if (stringField(envelope, 'reason') !== 'compiler-message') continue;
    const message = nestedRecord(envelope, 'message');
    const level = stringField(message, 'level');
    if (level !== 'error' && level !== 'warning') continue;
    const spans = toArray(message?.spans)
      .map(span => toRecord(span))
      .filter(span => span !== undefined);
    const primary = spans.find(span => span.is_primary === true) ?? spans[0];
    const code = nestedRecord(message, 'code');
    pushDiagnostic(diagnostics, input, {
      file: stringField(primary, 'file_name'),
      line: numberField(primary, 'line_start'),
      column: numberField(primary, 'column_start'),
      rule: stringField(code, 'code'),
      severity: level,
      message: stringField(message, 'message'),
    });
  }
  return diagnostics;
}

/** cargo test panic 行：thread 'x' panicked at file:line:col: */
export function parseRustTestPanic(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics = parseRustClippy(input);
  for (const line of `${input.stdout}\n${input.stderr}`.split('\n')) {
    const panic = /thread '([^']+)' panicked at (.*?):(\d+):(\d+):/.exec(line);
    if (!panic) continue;
    pushDiagnostic(diagnostics, input, {
      file: panic[2],
      line: Number.parseInt(panic[3], 10),
      column: Number.parseInt(panic[4], 10),
      severity: 'error',
      rule: 'test-failure',
      message: `test ${panic[1]} panicked`,
    });
  }
  return diagnostics;
}

/** go vet JSON：递归遍历找 posn/position + message 键对 */
export function parseGoVetJson(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  const visit = (value: unknown, analyzer?: string): void => {
    if (Array.isArray(value)) {
      for (const child of value) visit(child, analyzer);
      return;
    }
    const record = toRecord(value);
    if (!record) return;
    const position = stringField(record, 'posn') ?? stringField(record, 'position');
    const message = stringField(record, 'message');
    if (position && message) {
      const location = parseGoPosition(position);
      if (location) {
        pushDiagnostic(diagnostics, input, {
          file: location.file,
          line: location.line,
          column: location.column,
          rule: stringField(record, 'category') ?? analyzer,
          severity: 'warning',
          message,
        });
      }
      return;
    }
    for (const key of Object.keys(record)) visit(record[key], key);
  };
  for (const value of parseJsonValues(input.stdout)) visit(value);
  for (const value of parseJsonValues(input.stderr)) visit(value);
  return diagnostics;
}

/** go 位置串解析：file:line:col 或 file(line,col)，实现收敛在 parsersShared */

/** golangci-lint 行格式：file:line:col: message (rule) */
export function parseGolangciLines(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  const text = stripAnsiControlSequences(`${input.stdout}\n${input.stderr}`);
  for (const rawLine of text.split('\n')) {
    const match = /^(.+?):(\d+):(\d+):\s+(.*?)\s+\(([A-Za-z0-9_-]+)\)$/.exec(rawLine.trim());
    if (!match) continue;
    pushDiagnostic(diagnostics, input, {
      file: match[1],
      line: Number.parseInt(match[2], 10),
      column: Number.parseInt(match[3], 10),
      rule: match[5],
      severity: 'warning',
      message: match[4],
    });
  }
  return diagnostics;
}

/** ruff JSON：根数组，location/end_location 嵌套行号 */
export function parseRuffJson(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  for (const root of [...parseJsonValues(input.stdout), ...parseJsonValues(input.stderr)]) {
    for (const value of toArray(root)) {
      const record = toRecord(value);
      const location = nestedRecord(record, 'location');
      pushDiagnostic(diagnostics, input, {
        file: stringField(record, 'filename'),
        line: numberField(location, 'row'),
        column: numberField(location, 'column'),
        rule: stringField(record, 'code'),
        severity: 'warning',
        message: stringField(record, 'message'),
      });
    }
  }
  return diagnostics;
}
