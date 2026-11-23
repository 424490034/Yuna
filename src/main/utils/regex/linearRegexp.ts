/**
 * 线性时间正则 · 公共封装
 *
 * 用法与 `RegExp` 一致，但匹配由其自身的 Thompson NFA 引擎执行：搜索代价只与
 * 文本长度线性相关，用户可控模式不会造成灾难性回溯。不支持的语法在构造时抛出
 * {@link UnsupportedPatternError}，调用方应记录并降级，而不是回退到原生回溯。
 */
import { compilePattern } from './linearRegexpCompiler';
import { parsePattern } from './linearRegexpParser';
import { UnsupportedPatternError, type CompiledProgram } from './linearRegexpTypes';
import { findMatch, type VmFlags, type VmMatch } from './pikeVm';

export { UnsupportedPatternError };

/** 编译缓存上限 */
const CACHE_LIMIT = 512;

/** 已编译程序缓存（键：标志 + 源） */
const programCache = new Map<string, CompiledProgram>();

/** 取缓存的编译程序，缺失时解析并编译 */
function compiledFor(source: string, flags: string): CompiledProgram {
  const key = `${flags}\u0000${source}`;
  const cached = programCache.get(key);
  if (cached) {
    return cached;
  }
  const program = compilePattern(parsePattern(source, flags));
  if (programCache.size >= CACHE_LIMIT) {
    programCache.clear();
  }
  programCache.set(key, program);
  return program;
}

/** `ToLength`：非正数归零，超界截断 */
function toLength(value: unknown): number {
  const number = Math.trunc(Number(value));
  return Number.isNaN(number) || number <= 0 ? 0 : Math.min(number, Number.MAX_SAFE_INTEGER);
}

/** 写入自有 undefined 元素（与原生 exec 未参与分组一致） */
function defineUndefined(target: object, key: number | string): void {
  Object.defineProperty(target, key, { value: undefined, writable: true, enumerable: true, configurable: true });
}

/** 分组捕获的起止（未参与返回 undefined） */
function groupSpan(match: VmMatch, group: number): [number, number] | undefined {
  const start = match.captures[group * 2];
  const end = match.captures[group * 2 + 1];
  return start !== undefined && start >= 0 && end !== undefined && end >= 0 ? [start, end] : undefined;
}

/** 组装命名组对象 */
function namedGroups<T>(
  program: CompiledProgram,
  make: (group: number) => T,
): { [key: string]: T } | undefined {
  if (program.names.size === 0) {
    return undefined;
  }
  const groups: { [key: string]: T } = {};
  for (const [name, index] of program.names) {
    groups[name] = make(index);
  }
  return groups;
}

/** 把内部匹配结果转为 RegExpExecArray */
function toExecArray(
  program: CompiledProgram,
  text: string,
  match: VmMatch,
  withIndices: boolean,
): RegExpExecArray {
  const values: string[] = [text.slice(match.start, match.end)];
  for (let group = 1; group <= program.groupCount; group += 1) {
    const span = groupSpan(match, group);
    if (span) {
      values[group] = text.slice(span[0], span[1]);
    } else {
      defineUndefined(values, group);
    }
  }
  const result = values as unknown as RegExpExecArray;
  result.index = match.start;
  result.input = text;
  result.groups = namedGroups(program, (group) => {
    const span = groupSpan(match, group);
    return span ? text.slice(span[0], span[1]) : undefined;
  }) as { [key: string]: string } | undefined;
  if (withIndices) {
    const spans: Array<[number, number] | undefined> = [[match.start, match.end]];
    for (let group = 1; group <= program.groupCount; group += 1) {
      spans[group] = groupSpan(match, group);
    }
    const indices = spans as unknown as RegExpIndicesArray;
    indices.groups = namedGroups(program, (group) => groupSpan(match, group)) as
      | { [key: string]: [number, number] }
      | undefined;
    result.indices = indices;
  }
  return result;
}

/**
 * 不回溯的正则表达式
 *
 * 仅支持可自动机化的语法：字面量、字符类、点号、分组、择一、贪婪/惰性量词、
 * 锚点与单词边界；环视、反向引用、Unicode 属性等构造会显式抛出。
 */
export class LinearRegExp extends RegExp {
  /** 编译后的程序 */
  readonly #program: CompiledProgram;

  /** 运行时标志 */
  readonly #vmFlags: VmFlags;

  constructor(pattern: string | RegExp, flags?: string) {
    super(pattern, flags);
    if (this.flags.includes('v')) {
      throw new UnsupportedPatternError('v flag is not supported');
    }
    this.#program = compiledFor(this.source, this.flags);
    this.#vmFlags = {
      ignoreCase: this.flags.includes('i'),
      multiline: this.flags.includes('m'),
    };
  }

  /** 匹配并推进 lastIndex（global / sticky 时） */
  override exec(input: string): RegExpExecArray | null {
    const text = String(input);
    const advancing = this.global || this.sticky;
    const from = advancing ? toLength(this.lastIndex) : 0;
    const match = from > text.length
      ? undefined
      : findMatch(this.#program, text, from, { anchored: this.sticky, flags: this.#vmFlags });
    if (!match) {
      if (advancing) {
        this.lastIndex = 0;
      }
      return null;
    }
    if (advancing) {
      this.lastIndex = match.end;
    }
    return toExecArray(this.#program, text, match, this.hasIndices);
  }

  /** 测试是否存在匹配（global / sticky 时同 exec 语义） */
  override test(input: string): boolean {
    if (this.global || this.sticky) {
      return this.exec(input) !== null;
    }
    const text = String(input);
    return findMatch(this.#program, text, 0, { anchored: false, flags: this.#vmFlags }) !== undefined;
  }
}
