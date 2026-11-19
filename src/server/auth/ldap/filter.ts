import {
  encodeContext,
  encodeOctetString,
  encodeSequence,
  encodeTLV,
} from './ber';

/** LDAP 过滤器解析错误 */
export class LdapFilterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LdapFilterError';
  }
}

/** 断言解析结果 */
type Assertion =
  | { kind: 'presence' }
  | { kind: 'equal'; value: Buffer }
  | { kind: 'substring'; parts: Array<{ tag: number; value: Buffer }> };

/**
 * 判断字符是否为十六进制
 * @param value 字符
 * @returns 是否十六进制
 */
const isHex = (value: string): boolean => /^[0-9a-fA-F]$/.test(value);

/**
 * 解码断言值，处理反斜杠十六进制转义
 * @param raw 原始断言文本
 * @returns 字节分段与未转义星号数量
 */
const decodeAssertion = (
  raw: string,
): { segments: Buffer[]; stars: number } => {
  const segments: Buffer[] = [];
  let current: number[] = [];
  let stars = 0;
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === '\\') {
      const high = raw[index + 1];
      const low = raw[index + 2];
      if (high && low && isHex(high) && isHex(low)) {
        current.push(Number.parseInt(`${high}${low}`, 16));
        index += 2;
        continue;
      }
      current.push(0x5c);
      continue;
    }
    if (char === '*') {
      segments.push(Buffer.from(current));
      current = [];
      stars += 1;
      continue;
    }
    current.push(...Buffer.from(char, 'utf8'));
  }
  segments.push(Buffer.from(current));
  return { segments, stars };
};

/**
 * 构建断言
 * @param raw 原始断言文本
 * @returns 断言
 */
const buildAssertion = (raw: string): Assertion => {
  const { segments, stars } = decodeAssertion(raw);
  if (stars === 0) {
    return { kind: 'equal', value: segments[0] };
  }
  if (
    stars === 1 &&
    segments.length === 2 &&
    segments[0].length === 0 &&
    segments[1].length === 0
  ) {
    return { kind: 'presence' };
  }
  const parts: Array<{ tag: number; value: Buffer }> = [];
  const last = segments.length - 1;
  segments.forEach((segment, index) => {
    if (segment.length === 0) {
      return;
    }
    if (index === 0) {
      parts.push({ tag: 0x80, value: segment });
      return;
    }
    if (index === last) {
      parts.push({ tag: 0x82, value: segment });
      return;
    }
    parts.push({ tag: 0x81, value: segment });
  });
  return { kind: 'substring', parts };
};

/**
 * 编码属性值断言
 * @param tag 标签
 * @param attribute 属性
 * @param value 断言值
 * @returns 编码结果
 */
const encodeAssertion = (
  tag: number,
  attribute: string,
  value: Buffer,
): Buffer =>
  encodeTLV(
    0xa0 | (tag & 0x1f),
    encodeSequence([encodeOctetString(attribute), encodeOctetString(value)]),
  );

/** 过滤器解析位置 */
interface ParserState {
  /** 原始文本 */
  input: string;
  /** 当前位置 */
  index: number;
}

/**
 * 跳过空白
 * @param state 解析状态
 */
const skipWhitespace = (state: ParserState): void => {
  while (state.index < state.input.length && /\s/.test(state.input[state.index])) {
    state.index += 1;
  }
};

/**
 * 读取属性名
 * @param state 解析状态
 * @returns 属性名
 */
const readAttribute = (state: ParserState): string => {
  const start = state.index;
  while (state.index < state.input.length) {
    const char = state.input[state.index];
    if (char === '=' || char === '<' || char === '>' || char === '~' || char === ')') {
      break;
    }
    state.index += 1;
  }
  const attribute = state.input.slice(start, state.index).trim();
  if (!attribute) {
    throw new LdapFilterError('LDAP 过滤器缺少属性名');
  }
  return attribute;
};

/**
 * 读取断言原文
 * @param state 解析状态
 * @returns 断言原文
 */
const readValue = (state: ParserState): string => {
  const start = state.index;
  while (state.index < state.input.length) {
    const char = state.input[state.index];
    if (char === '\\') {
      state.index += 3;
      continue;
    }
    if (char === ')') {
      break;
    }
    state.index += 1;
  }
  return state.input.slice(start, Math.min(state.index, state.input.length));
};

/**
 * 解析单个过滤器
 * @param state 解析状态
 * @returns 编码结果
 */
const parseFilter = (state: ParserState): Buffer => {
  skipWhitespace(state);
  if (state.input[state.index] !== '(') {
    throw new LdapFilterError('LDAP 过滤器缺少左括号');
  }
  state.index += 1;
  skipWhitespace(state);
  const operator = state.input[state.index];
  if (operator === '&' || operator === '|') {
    state.index += 1;
    const items: Buffer[] = [];
    skipWhitespace(state);
    while (state.input[state.index] === '(') {
      items.push(parseFilter(state));
      skipWhitespace(state);
    }
    if (items.length === 0) {
      throw new LdapFilterError('LDAP 逻辑过滤器缺少子项');
    }
    if (state.input[state.index] !== ')') {
      throw new LdapFilterError('LDAP 过滤器缺少右括号');
    }
    state.index += 1;
    return encodeContext(operator === '&' ? 0 : 1, Buffer.concat(items), true);
  }
  if (operator === '!') {
    state.index += 1;
    const item = parseFilter(state);
    skipWhitespace(state);
    if (state.input[state.index] !== ')') {
      throw new LdapFilterError('LDAP 过滤器缺少右括号');
    }
    state.index += 1;
    return encodeContext(2, item, true);
  }

  const attribute = readAttribute(state);
  const comparison = state.input[state.index];
  if (comparison === '>') {
    if (state.input[state.index + 1] !== '=') {
      throw new LdapFilterError('LDAP 过滤器比较符非法');
    }
    state.index += 2;
    return encodeAssertion(5, attribute, decodeAssertion(readValue(state)).segments[0]);
  }
  if (comparison === '<') {
    if (state.input[state.index + 1] !== '=') {
      throw new LdapFilterError('LDAP 过滤器比较符非法');
    }
    state.index += 2;
    return encodeAssertion(6, attribute, decodeAssertion(readValue(state)).segments[0]);
  }
  if (comparison === '~') {
    if (state.input[state.index + 1] !== '=') {
      throw new LdapFilterError('LDAP 过滤器比较符非法');
    }
    state.index += 2;
    return encodeAssertion(8, attribute, decodeAssertion(readValue(state)).segments[0]);
  }
  if (comparison !== '=') {
    throw new LdapFilterError('LDAP 过滤器比较符非法');
  }
  state.index += 1;
  const assertion = buildAssertion(readValue(state));
  if (state.input[state.index] !== ')') {
    throw new LdapFilterError('LDAP 过滤器缺少右括号');
  }
  state.index += 1;
  if (assertion.kind === 'presence') {
    return encodeContext(7, Buffer.from(attribute, 'utf8'), false);
  }
  if (assertion.kind === 'equal') {
    return encodeAssertion(3, attribute, assertion.value);
  }
  return encodeTLV(
    0xa4,
    encodeSequence([
      encodeOctetString(attribute),
      encodeSequence(
        assertion.parts.map((part) =>
          encodeContext(part.tag & 0x1f, part.value, false),
        ),
      ),
    ]),
  );
};

/**
 * 解析 LDAP 过滤器文本
 * @param input 过滤器文本
 * @returns BER 编码结果
 */
export const parseLdapFilter = (input: string): Buffer => {
  const state: ParserState = { input, index: 0 };
  const result = parseFilter(state);
  skipWhitespace(state);
  if (state.index !== input.length) {
    throw new LdapFilterError('LDAP 过滤器存在多余内容');
  }
  return result;
};

/**
 * 转义断言值
 * @param value 原始值
 * @returns 转义后的值
 */
export const escapeLdapValue = (value: string): string =>
  value.replace(/[\\*()\0]/g, (char) => {
    if (char === '\0') {
      return '\\00';
    }
    return `\\${char.charCodeAt(0).toString(16).padStart(2, '0')}`;
  });

/**
 * 应用过滤器模板
 * @param template 模板
 * @param username 用户名
 * @returns 过滤器文本
 */
export const applyFilterTemplate = (
  template: string,
  username: string,
): string => template.replace(/\{\{username\}\}/g, escapeLdapValue(username));
