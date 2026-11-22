/**
 * 线性时间正则 · 解析游标工具
 *
 * 解析器与被提取的字符类/转义子模块共享同一游标状态与读取原语。
 */
import { UnsupportedPatternError } from './linearRegexpTypes';

/** 解析状态 */
export interface ParserState {
  /** 模式源 */
  source: string;
  /** 当前游标 */
  index: number;
  /** 捕获组计数 */
  groupCount: number;
  /** 命名组映射 */
  names: Map<string, number>;
  /** 是否 dotAll */
  dotAll: boolean;
}

/** 当前是否已到源末尾 */
export function atEnd(state: ParserState): boolean {
  return state.index >= state.source.length;
}

/** 查看当前字符 */
export function peek(state: ParserState): string {
  return state.source[state.index] ?? '';
}

/** 前进一个字符 */
export function advance(state: ParserState): string {
  const char = state.source[state.index] ?? '';
  state.index += 1;
  return char;
}

/** 读取指定长度的十六进制 */
export function readHex(state: ParserState, count: number): number {
  const text = state.source.slice(state.index, state.index + count);
  if (text.length !== count || !/^[0-9A-Fa-f]+$/.test(text)) {
    throw new UnsupportedPatternError(`invalid hex escape at ${state.index}`);
  }
  state.index += count;
  return Number.parseInt(text, 16);
}

/** 读取控制字符转义 */
export function readControlCode(state: ParserState): number {
  const char = advance(state);
  if (char === '') {
    throw new UnsupportedPatternError('unterminated control escape');
  }
  return char.charCodeAt(0) & 0x1f;
}
