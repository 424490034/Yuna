/**
 * 线性时间正则 · 字符类与转义解析
 *
 * 处理 `[...]`、点号类转义（\d/\w/\s 及其反集）、字面转义与控制字符，
 * 以及无法自动机化的反向引用/属性转义的显式拒绝。
 */
import { complementRanges, setFromEscape } from './charClass';
import { advance, atEnd, peek, readControlCode, readHex, type ParserState } from './linearRegexpScan';
import {
  UnsupportedPatternError,
  type CharRange,
  type CharSet,
  type RegexNode,
} from './linearRegexpTypes';

/** 字符类内的原子（码元或集合） */
type ClassAtom = { kind: 'code'; code: number } | { kind: 'set'; ranges: CharRange[] };

/** 解析字符类 */
export function parseCharacterClass(state: ParserState): RegexNode {
  advance(state);
  let negated = false;
  if (peek(state) === '^') {
    advance(state);
    negated = true;
  }
  const ranges: CharRange[] = [];
  let first = true;
  for (;;) {
    if (atEnd(state)) {
      throw new UnsupportedPatternError('unterminated character class');
    }
    if (peek(state) === ']' && !first) {
      advance(state);
      break;
    }
    first = false;
    const head = parseClassAtom(state);
    if (head.kind === 'set') {
      ranges.push(...head.ranges);
      continue;
    }
    if (peek(state) === '-' && state.source[state.index + 1] !== ']' && !atEnd(state)) {
      advance(state);
      const tail = parseClassAtom(state);
      if (tail.kind === 'set') {
        ranges.push({ from: head.code, to: head.code }, { from: 0x2d, to: 0x2d }, ...tail.ranges);
        continue;
      }
      ranges.push({ from: Math.min(head.code, tail.code), to: Math.max(head.code, tail.code) });
      continue;
    }
    ranges.push({ from: head.code, to: head.code });
  }
  const set: CharSet = { ranges, negated };
  return { type: 'set', set };
}

/** 解析字符类内的单个原子 */
function parseClassAtom(state: ParserState): ClassAtom {
  if (peek(state) !== '\\') {
    return { kind: 'code', code: advance(state).charCodeAt(0) };
  }
  advance(state);
  const letter = advance(state);
  const builtin = setFromEscape(letter);
  if (builtin) {
    return { kind: 'set', ranges: builtin.negated ? complementRanges(builtin.ranges) : [...builtin.ranges] };
  }
  return { kind: 'code', code: classEscapeCode(state, letter) };
}

/** 字符类转义到码元 */
function classEscapeCode(state: ParserState, letter: string): number {
  switch (letter) {
    case 'b':
      return 0x08;
    case 'n':
      return 0x0a;
    case 'r':
      return 0x0d;
    case 't':
      return 0x09;
    case 'f':
      return 0x0c;
    case 'v':
      return 0x0b;
    case '0':
      return 0;
    case 'x':
      return readHex(state, 2);
    case 'u':
      return readUnicodeClassCode(state);
    case 'c':
      return readControlCode(state);
    default:
      if (letter >= '1' && letter <= '9') {
        throw new UnsupportedPatternError('backreference is not supported');
      }
      return letter.charCodeAt(0);
  }
}

/** 读取字符类内的 Unicode 转义 */
function readUnicodeClassCode(state: ParserState): number {
  if (peek(state) !== '{') {
    return readHex(state, 4);
  }
  advance(state);
  const start = state.index;
  while (!atEnd(state) && peek(state) !== '}') {
    advance(state);
  }
  const text = state.source.slice(start, state.index);
  if (peek(state) !== '}' || !/^[0-9A-Fa-f]+$/.test(text)) {
    throw new UnsupportedPatternError(`invalid unicode escape at ${state.index}`);
  }
  advance(state);
  const code = Number.parseInt(text, 16);
  if (code > 0xffff) {
    throw new UnsupportedPatternError('astral code point in character class');
  }
  return code;
}

/** 解析转义原子 */
export function parseEscapeAtom(state: ParserState): RegexNode {
  advance(state);
  const letter = advance(state);
  if (letter === 'b') {
    return { type: 'wordBoundary', negate: false };
  }
  if (letter === 'B') {
    return { type: 'wordBoundary', negate: true };
  }
  const builtin = setFromEscape(letter);
  if (builtin) {
    return { type: 'set', set: builtin };
  }
  const codes: Record<string, number> = { n: 0x0a, r: 0x0d, t: 0x09, f: 0x0c, v: 0x0b, 0: 0 };
  const literal = codes[letter];
  if (literal !== undefined) {
    return { type: 'literal', code: literal };
  }
  if (letter === 'x') {
    return { type: 'literal', code: readHex(state, 2) };
  }
  if (letter === 'u') {
    return parseUnicodeEscape(state);
  }
  if (letter === 'c') {
    return { type: 'literal', code: readControlCode(state) };
  }
  if (letter === 'k' || letter === 'p' || letter === 'P') {
    throw new UnsupportedPatternError(`escape "\\${letter}"`);
  }
  if (letter >= '1' && letter <= '9') {
    throw new UnsupportedPatternError('backreference is not supported');
  }
  if (letter === 'A' || letter === 'z' || letter === 'Z' || letter === 'G') {
    throw new UnsupportedPatternError(`escape "\\${letter}"`);
  }
  return { type: 'literal', code: letter.charCodeAt(0) };
}

/** 解析 Unicode 转义（含 \u{...}） */
function parseUnicodeEscape(state: ParserState): RegexNode {
  if (peek(state) !== '{') {
    return { type: 'literal', code: readHex(state, 4) };
  }
  advance(state);
  const start = state.index;
  while (!atEnd(state) && peek(state) !== '}') {
    advance(state);
  }
  const text = state.source.slice(start, state.index);
  if (peek(state) !== '}' || !/^[0-9A-Fa-f]+$/.test(text)) {
    throw new UnsupportedPatternError(`invalid unicode escape at ${state.index}`);
  }
  advance(state);
  const code = Number.parseInt(text, 16);
  if (code <= 0xffff) {
    return { type: 'literal', code };
  }
  const offset = code - 0x10000;
  const high = 0xd800 + (offset >> 10);
  const low = 0xdc00 + (offset & 0x3ff);
  return { type: 'sequence', items: [{ type: 'literal', code: high }, { type: 'literal', code: low }] };
}
