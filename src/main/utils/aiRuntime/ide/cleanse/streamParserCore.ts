/**
 * 流式诊断增量解析（CL2）
 * 检查器运行中按增量喂入输出，只在「已完整且可独立解析」的边界切分：
 * 行式格式按行闭合切分，JSON 格式只在文档闭合后切分，避免半截结构误判。
 */
import { stripAnsiControlSequences } from '../terminal/ansiStripCore';
import { parseCleansePrimary } from './parsersCore';
import { dedupeDiagnostics } from './parsersShared';
import type { CleanseDiagnostic, CleanseParserInput, CleanseParserKind } from './cleanseTypes';

/** 单流的切分边界：按行，或只在 JSON 文档外按行 */
type CleanseStreamFraming = 'lines' | 'json';

/** 每种格式在 stdout/stderr 上的切分边界 */
const STREAM_FRAMING: Readonly<Record<CleanseParserKind, { stdout: CleanseStreamFraming; stderr: CleanseStreamFraming }>> = {
  rust: { stdout: 'json', stderr: 'lines' },
  'rust-test': { stdout: 'json', stderr: 'lines' },
  go: { stdout: 'json', stderr: 'json' },
  golangci: { stdout: 'lines', stderr: 'lines' },
  ruff: { stdout: 'json', stderr: 'json' },
  pytest: { stdout: 'lines', stderr: 'lines' },
  mypy: { stdout: 'lines', stderr: 'lines' },
  tsc: { stdout: 'lines', stderr: 'lines' },
  eslint: { stdout: 'json', stderr: 'json' },
  stylelint: { stdout: 'json', stderr: 'json' },
  kotlin: { stdout: 'lines', stderr: 'lines' },
  gradle: { stdout: 'lines', stderr: 'lines' },
  javac: { stdout: 'lines', stderr: 'lines' },
  dotnet: { stdout: 'lines', stderr: 'lines' },
  'clang-tidy': { stdout: 'lines', stderr: 'lines' },
  generic: { stdout: 'lines', stderr: 'lines' },
};

/** 流式解析器契约：喂入增量，返回本轮新完成的诊断 */
export interface CleanseStreamParser {
  /** 喂入 stdout/stderr 增量；返回新完成的诊断（跨调用去重） */
  push(stdoutDelta: string, stderrDelta: string): CleanseDiagnostic[];
}

/**
 * 创建流式增量解析器
 *
 * @param kind 检查器输出格式
 * @param context 检查器与项目上下文（不含输出正文）
 * @returns 增量解析器
 */
export function createCleanseStreamParser(
  kind: CleanseParserKind,
  context: Omit<CleanseParserInput, 'stdout' | 'stderr'>,
): CleanseStreamParser {
  const framing = STREAM_FRAMING[kind];
  const stdoutCutter = new StreamCutter(framing.stdout);
  const stderrCutter = new StreamCutter(framing.stderr);
  const emitted = new Set<string>();
  return {
    push(stdoutDelta: string, stderrDelta: string): CleanseDiagnostic[] {
      const stdout = stdoutCutter.push(stdoutDelta);
      const stderr = stderrCutter.push(stderrDelta);
      if (!stdout && !stderr) return [];
      const parsed = parseCleansePrimary(kind, { ...context, stdout, stderr });
      const fresh = dedupeDiagnostics(parsed).filter(diagnostic => {
        const key = diagnosticIdentity(diagnostic);
        if (emitted.has(key)) return false;
        emitted.add(key);
        return true;
      });
      return fresh;
    },
  };
}

/** 诊断身份键（跨增量去重） */
function diagnosticIdentity(diagnostic: CleanseDiagnostic): string {
  return [diagnostic.file ?? '', diagnostic.line ?? '', diagnostic.column ?? '', diagnostic.rule ?? '', diagnostic.message].join(
    '\u0000',
  );
}

/**
 * 单流切分器：累积半截行，按边界吐出可独立解析的完整片段
 * JSON 模式下文档外按行切分，文档内行先挂起，闭合后才吐出。
 */
class StreamCutter {
  readonly #json: boolean;
  /** 尚未齐行的尾部原文 */
  #partial = '';
  /** 文档未闭合期间挂起的完整行 */
  #held: string[] = [];
  // info 与 parseJsonValues 一致的扫描状态
  #inDocument = false;
  #depth = 0;
  #inString = false;
  #escaped = false;
  #lineHasText = false;

  constructor(framing: CleanseStreamFraming) {
    this.#json = framing === 'json';
  }

  /** 喂入增量，返回可解析片段（无完整片段返回空串） */
  push(chunk: string): string {
    if (!chunk) return '';
    this.#partial += chunk;
    const newline = this.#partial.lastIndexOf('\n');
    if (newline < 0) return '';
    const complete = stripAnsiControlSequences(this.#partial.slice(0, newline + 1));
    this.#partial = this.#partial.slice(newline + 1);
    if (!this.#json) return complete;
    const cut = this.#scan(complete);
    if (cut === 0) {
      this.#held.push(complete);
      return '';
    }
    this.#held.push(complete.slice(0, cut));
    const emitted = this.#held.join('');
    this.#held = cut < complete.length ? [complete.slice(cut)] : [];
    return emitted;
  }

  /**
   * 扫描新增完整行，返回最后一个「文档外行尾」偏移（无则 0）
   * 文档只在行首非空白字符处开启，普通文本里的花括号不会挂起整条流。
   */
  #scan(text: string): number {
    let cut = 0;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (!this.#inDocument) {
        if (char === '\n') {
          cut = index + 1;
          this.#lineHasText = false;
        } else if (!this.#lineHasText && (char === '{' || char === '[')) {
          this.#inDocument = true;
          this.#depth = 1;
          this.#inString = false;
          this.#escaped = false;
        } else if (char !== ' ' && char !== '\t' && char !== '\r') {
          this.#lineHasText = true;
        }
        continue;
      }
      if (this.#inString) {
        if (this.#escaped) this.#escaped = false;
        else if (char === '\\') this.#escaped = true;
        else if (char === '"') this.#inString = false;
        continue;
      }
      if (char === '"') this.#inString = true;
      else if (char === '{' || char === '[') this.#depth += 1;
      else if (char === '}' || char === ']') this.#depth -= 1;
      if (this.#depth === 0) this.#inDocument = false;
    }
    return cut;
  }
}
