/**
 * 诊断解析核心（AG2）
 * 解析入口与行正则族：按格式分发到 JSON 族/行族解析器，
 * 主解析零命中时按白名单回退通用行解析，异常统一降级兜底诊断。
 */
import { stripAnsiControlSequences } from '../terminal/ansiStripCore';
import {
  type CleanseDiagnostic,
  type CleanseParserInput,
  type CleanseParserKind,
} from './cleanseTypes';
import {
  parseGoVetJson,
  parseGolangciLines,
  parseRuffJson,
  parseRustClippy,
  parseRustTestPanic,
} from './parsersJsonFormats';
import { parseGradleLines, parseJavacLines, parseKotlinLines } from './parsersCompiled';
import { parseClangTidyLines, parseDotnetLines } from './parsersDotnet';
import {
  dedupeDiagnostics,
  numberField,
  parseJsonValues,
  pushDiagnostic,
  stringField,
  toArray,
  toRecord,
} from './parsersShared';

/**
 * 解析入口：按格式分发主解析器；主解析零命中时先试通用行解析，
 * 仍无结果则整段输出收敛为单条兜底 info 诊断，保证不丢信息不炸。
 */
export function parseCleanseDiagnostics(kind: CleanseParserKind, input: CleanseParserInput): CleanseDiagnostic[] {
  try {
    const parsed = parsePrimary(kind, input);
    if (parsed.length > 0) return dedupeDiagnostics(parsed);
    const generic = parseGenericText(input);
    if (generic.length > 0) return dedupeDiagnostics(generic);
  } catch {
    // 主解析异常，走整段兜底
  }
  return dedupeDiagnostics(fallbackTextDiagnostics(input));
}

/** 按格式分发主解析（不含通用回退；流式增量解析复用） */
export function parseCleansePrimary(kind: CleanseParserKind, input: CleanseParserInput): CleanseDiagnostic[] {
  try {
    return parsePrimary(kind, input);
  } catch {
    // info 主解析异常按零命中处理，由调用方决定是否兜底
    return [];
  }
}

/** 编译型语言格式 → 解析器（行族实现单独模块，避免入口臃肿） */
const COMPILED_PARSERS: Partial<Record<CleanseParserKind, (input: CleanseParserInput) => CleanseDiagnostic[]>> = {
  kotlin: parseKotlinLines,
  gradle: parseGradleLines,
  javac: parseJavacLines,
  dotnet: parseDotnetLines,
  'clang-tidy': parseClangTidyLines,
};

/** 按格式分发主解析 */
function parsePrimary(kind: CleanseParserKind, input: CleanseParserInput): CleanseDiagnostic[] {
  const compiled = COMPILED_PARSERS[kind];
  if (compiled) return compiled(input);
  switch (kind) {
    case 'rust':
      return parseRustClippy(input);
    case 'rust-test':
      return parseRustTestPanic(input);
    case 'go':
      return parseGoVetJson(input);
    case 'golangci':
      return parseGolangciLines(input);
    case 'ruff':
      return parseRuffJson(input);
    case 'pytest':
      return parsePytestLines(input);
    case 'mypy':
      return parseMypyLines(input);
    case 'tsc':
      return parseTscLines(input);
    case 'eslint':
      return parseEslintJson(input);
    case 'stylelint':
      return parseStylelintJson(input);
    case 'generic':
      return parseGenericText(input);
    default:
      return parseGenericText(input);
  }
}

/** eslint JSON：文件数组 → messages，severity 数字档位 */
function parseEslintJson(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  for (const root of [...parseJsonValues(input.stdout), ...parseJsonValues(input.stderr)]) {
    for (const fileValue of toArray(root)) {
      const fileRecord = toRecord(fileValue);
      for (const messageValue of toArray(fileRecord?.messages)) {
        const message = toRecord(messageValue);
        pushDiagnostic(diagnostics, input, {
          file: stringField(fileRecord, 'filePath'),
          line: numberField(message, 'line'),
          column: numberField(message, 'column'),
          rule: stringField(message, 'ruleId'),
          severity: numberField(message, 'severity'),
          message: stringField(message, 'message'),
        });
      }
    }
  }
  return diagnostics;
}

/** stylelint JSON：文件数组 → warnings，rule/severity/text 三元组 */
function parseStylelintJson(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  for (const root of [...parseJsonValues(input.stdout), ...parseJsonValues(input.stderr)]) {
    for (const value of toArray(root)) {
      const record = toRecord(value);
      const source = stringField(record, 'source');
      if (!source) continue;
      for (const warning of toArray(record?.warnings)) {
        const entry = toRecord(warning);
        pushDiagnostic(diagnostics, input, {
          file: source,
          line: numberField(entry, 'line'),
          column: numberField(entry, 'column'),
          rule: stringField(entry, 'rule'),
          severity: stringField(entry, 'severity'),
          message: stringField(entry, 'text'),
        });
      }
    }
  }
  return diagnostics;
}

/** pytest 失败行：FAIL/ERROR 路径::用例 与 file:line: 断言定位 */
function parsePytestLines(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  const text = stripAnsiControlSequences(`${input.stdout}\n${input.stderr}`);
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    const outcome = /^(?:FAIL|ERROR)(?:ED)?\s+(.+?\.py)(?:::.+?)?(?:\s+-\s+.+)?$/.exec(line);
    if (outcome) {
      pushDiagnostic(diagnostics, input, {
        file: outcome[1],
        severity: 'error',
        rule: 'test-failure',
        message: line,
      });
      continue;
    }
    const assertion = /^(.+?\.py):(\d+):\s*(.+)$/.exec(line);
    if (assertion) {
      pushDiagnostic(diagnostics, input, {
        file: assertion[1],
        line: Number.parseInt(assertion[2], 10),
        severity: 'error',
        rule: 'test-failure',
        message: assertion[3],
      });
    }
  }
  return diagnostics;
}

/** mypy 行格式：file:line: severity[code]: message */
function parseMypyLines(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  const text = stripAnsiControlSequences(`${input.stdout}\n${input.stderr}`);
  for (const rawLine of text.split('\n')) {
    const match = /^(.+?):(\d+)(?::(\d+))?:\s*(error|warning|note)\s*(?:\[([^\]]+)\])?:\s*(.*)$/.exec(rawLine.trim());
    if (!match) continue;
    pushDiagnostic(diagnostics, input, {
      file: match[1],
      line: Number.parseInt(match[2], 10),
      column: match[3] ? Number.parseInt(match[3], 10) : undefined,
      rule: match[5],
      severity: match[4],
      message: match[6],
    });
  }
  return diagnostics;
}

/** tsc 诊断行：file(line,col): error/warning TSxxxx: message */
function parseTscLines(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  const text = stripAnsiControlSequences(`${input.stdout}\n${input.stderr}`);
  for (const rawLine of text.split('\n')) {
    const match = /^(.+?)\((\d+),(\d+)\):\s*(error|warning)\s+(TS\d+):\s*(.*)$/.exec(rawLine.trim());
    if (!match) continue;
    pushDiagnostic(diagnostics, input, {
      file: match[1],
      line: Number.parseInt(match[2], 10),
      column: Number.parseInt(match[3], 10),
      rule: match[5],
      severity: match[4],
      message: match[6],
    });
  }
  return diagnostics;
}

/** 通用行解析：MSVC 与 gcc 两大诊断行形态 */
function parseGenericText(input: CleanseParserInput): CleanseDiagnostic[] {
  const diagnostics: CleanseDiagnostic[] = [];
  const text = stripAnsiControlSequences(`${input.stdout}\n${input.stderr}`);
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const msvc = /^(.*?)\((\d+),(\d+)\):\s*(error|warning|info)(?:\s+([A-Za-z]+\d+))?:\s*(.*)$/i.exec(line);
    if (msvc) {
      pushDiagnostic(diagnostics, input, {
        file: msvc[1],
        line: Number.parseInt(msvc[2], 10),
        column: Number.parseInt(msvc[3], 10),
        rule: msvc[5],
        severity: msvc[4],
        message: msvc[6],
      });
      continue;
    }
    const gcc = /^(.*?):(\d+)(?::(\d+))?:\s*(error|warning|info|note)(?:\s*\[([^\]]+)\])?:\s*(.*)$/i.exec(line);
    if (!gcc) continue;
    pushDiagnostic(diagnostics, input, {
      file: gcc[1],
      line: Number.parseInt(gcc[2], 10),
      column: gcc[3] ? Number.parseInt(gcc[3], 10) : undefined,
      rule: gcc[5],
      severity: gcc[4],
      message: gcc[6],
    });
  }
  return diagnostics;
}

/** 兜底：整段输出收敛为单条低级别诊断（无法结构化时不丢信息） */
function fallbackTextDiagnostics(input: CleanseParserInput): CleanseDiagnostic[] {
  const text = stripAnsiControlSequences(`${input.stdout}\n${input.stderr}`).trim();
  if (!text) return [];
  return [
    {
      checker: input.checker,
      severity: 'info',
      message: text.slice(0, 4000),
    },
  ];
}
