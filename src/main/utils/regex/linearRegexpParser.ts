/**
 * 线性时间正则 · 语法解析
 *
 * 把模式源解析为语法树，仅接受可自动机化的构造；环视、反向引用、Unicode 属性
 * 等无法线性化的语法明确抛出 {@link UnsupportedPatternError}，由调用方降级。
 */
import { DOT_ALL_SET, DOT_SET } from './charClass';
import { parseCharacterClass, parseEscapeAtom } from './linearRegexpCharClass';
import { advance, atEnd, peek, type ParserState } from './linearRegexpScan';
import { UnsupportedPatternError, type ParsedPattern, type RegexNode } from './linearRegexpTypes';

/** 重复次数上限（防止编译膨胀） */
const MAX_REPEAT = 1000;

/** 解析顶层模式 */
export function parsePattern(source: string, flags: string): ParsedPattern {
  const state: ParserState = {
    source,
    index: 0,
    groupCount: 0,
    names: new Map<string, number>(),
    dotAll: flags.includes('s'),
  };
  const root = parseAlternation(state);
  if (!atEnd(state)) {
    throw new UnsupportedPatternError(`unexpected "${peek(state)}" at ${state.index}`);
  }
  return { root, groupCount: state.groupCount, names: state.names };
}

/** 解析择一表达式 */
function parseAlternation(state: ParserState): RegexNode {
  const options: RegexNode[] = [parseSequence(state)];
  while (peek(state) === '|') {
    advance(state);
    options.push(parseSequence(state));
  }
  return options.length === 1 ? (options[0] as RegexNode) : { type: 'alternation', options };
}

/** 解析顺序表达式 */
function parseSequence(state: ParserState): RegexNode {
  const items: RegexNode[] = [];
  while (!atEnd(state) && peek(state) !== '|' && peek(state) !== ')') {
    items.push(parseTerm(state));
  }
  return items.length === 1 ? (items[0] as RegexNode) : { type: 'sequence', items };
}

/** 解析单个原子及其量词 */
function parseTerm(state: ParserState): RegexNode {
  const atom = parseAtom(state);
  return parseQuantifier(state, atom);
}

/** 解析原子 */
function parseAtom(state: ParserState): RegexNode {
  const char = peek(state);
  switch (char) {
    case '(':
      return parseGroup(state);
    case '[':
      return parseCharacterClass(state);
    case '.':
      advance(state);
      return { type: 'set', set: state.dotAll ? DOT_ALL_SET : DOT_SET };
    case '^':
      advance(state);
      return { type: 'anchor', kind: 'start' };
    case '$':
      advance(state);
      return { type: 'anchor', kind: 'end' };
    case '\\':
      return parseEscapeAtom(state);
    default:
      advance(state);
      return { type: 'literal', code: char.charCodeAt(0) };
  }
}

/** 解析分组 */
function parseGroup(state: ParserState): RegexNode {
  advance(state);
  let capturing = true;
  let name: string | undefined;
  if (peek(state) === '?') {
    advance(state);
    const marker = peek(state);
    if (marker === ':') {
      advance(state);
      capturing = false;
    } else if (marker === '=' || marker === '!') {
      throw new UnsupportedPatternError('lookahead is not supported');
    } else if (marker === '<') {
      advance(state);
      const ahead = peek(state);
      if (ahead === '=' || ahead === '!') {
        throw new UnsupportedPatternError('lookbehind is not supported');
      }
      name = readGroupName(state);
      state.groupCount += 1;
      state.names.set(name, state.groupCount);
    } else {
      throw new UnsupportedPatternError('group modifier "?"');
    }
  } else {
    state.groupCount += 1;
  }
  const index = name === undefined ? (capturing ? state.groupCount : 0) : state.names.get(name) ?? 0;
  const body = parseAlternation(state);
  if (peek(state) !== ')') {
    throw new UnsupportedPatternError('unterminated group');
  }
  advance(state);
  return { type: 'group', capturing, index, body };
}

/** 读取命名组名称（游标停在 ">" 之后） */
function readGroupName(state: ParserState): string {
  const start = state.index;
  while (!atEnd(state) && peek(state) !== '>') {
    advance(state);
  }
  if (atEnd(state)) {
    throw new UnsupportedPatternError('unterminated group name');
  }
  const name = state.source.slice(start, state.index);
  advance(state);
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
    throw new UnsupportedPatternError(`invalid group name "${name}"`);
  }
  return name;
}

/** 解析量词 */
function parseQuantifier(state: ParserState, atom: RegexNode): RegexNode {
  const char = peek(state);
  let min = 0;
  let max: number = Infinity;
  if (char === '*') {
    advance(state);
  } else if (char === '+') {
    advance(state);
    min = 1;
  } else if (char === '?') {
    advance(state);
    max = 1;
  } else if (char === '{') {
    const bounds = readBounds(state);
    if (!bounds) {
      return atom;
    }
    min = bounds.min;
    max = bounds.max;
  } else {
    return atom;
  }
  if (min > MAX_REPEAT || (max !== Infinity && max > MAX_REPEAT)) {
    throw new UnsupportedPatternError(`repeat bound exceeds ${MAX_REPEAT}`);
  }
  if (max !== Infinity && max < min) {
    throw new UnsupportedPatternError('invalid repeat bounds');
  }
  const lazy = peek(state) === '?';
  if (lazy) {
    advance(state);
  }
  return { type: 'repeat', min, max, lazy, body: atom };
}

/** 读取十进制数字串（至少一位），返回文本 */
function readDigits(state: ParserState): string {
  const start = state.index;
  while (!atEnd(state)) {
    const code = state.source.charCodeAt(state.index);
    if (code < 0x30 || code > 0x39) {
      break;
    }
    state.index += 1;
  }
  return state.source.slice(start, state.index);
}

/** 读取 `{m}` / `{m,}` / `{m,n}`；非量词形态返回 null */
function readBounds(state: ParserState): { min: number; max: number } | null {
  if (peek(state) !== '{') {
    return null;
  }
  const saved = state.index;
  advance(state);
  const minText = readDigits(state);
  if (minText === '') {
    state.index = saved;
    return null;
  }
  const min = Number.parseInt(minText, 10);
  if (peek(state) === '}') {
    advance(state);
    return { min, max: min };
  }
  if (peek(state) !== ',') {
    state.index = saved;
    return null;
  }
  advance(state);
  const maxText = readDigits(state);
  if (peek(state) !== '}') {
    state.index = saved;
    return null;
  }
  advance(state);
  const max = maxText === '' ? Infinity : Number.parseInt(maxText, 10);
  return { min, max };
}
