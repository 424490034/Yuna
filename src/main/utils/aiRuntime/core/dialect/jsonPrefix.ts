/**
 * 严格 JSON 前缀分类（RFC 8259）
 *
 * 口径：'complete' 恰好一个完整 JSON 值；'prefix' 仍是合法 JSON 值的前缀；
 * 'invalid' 任何后缀都无法合法。故意从严：宽容修复会掩盖「参数仍在书写中」的判定信号。
 */

/** 分类结论 */
export type JsonPrefixState = 'complete' | 'prefix' | 'invalid';

/** 解析位置期待 */
const enum Expect {
  Value,
  ObjKeyOrEnd,
  ObjKey,
  ObjColon,
  ObjCommaOrEnd,
  ArrValueOrEnd,
  ArrCommaOrEnd,
  End,
}

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const LEFT_BRACE = 0x7b;
const LEFT_BRACKET = 0x5b;
/** 合法转义字符（\" \\ \/ b f n r t） */
const VALID_ESCAPE = new Set([0x22, 0x5c, 0x2f, 0x62, 0x66, 0x6e, 0x72, 0x74]);

/** 判定十六进制数字（\uXXXX 转义用） */
function isHexDigit(code: number): boolean {
  return (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x46) || (code >= 0x61 && code <= 0x66);
}

/**
 * 分类文本相对严格 JSON 的形态
 *
 * @param text 待分类文本
 * @returns 分类结论
 */
export function classifyJsonPrefix(text: string): JsonPrefixState {
  const n = text.length;
  let i = 0;
  // info 容器栈：true 为对象，false 为数组
  const stack: boolean[] = [];
  let expect = Expect.Value;

  /** 消费字符串：1 完成 / 0 前缀 / -1 非法 */
  const scanString = (): 1 | 0 | -1 => {
    i += 1;
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === QUOTE) {
        i += 1;
        return 1;
      }
      if (c === BACKSLASH) {
        i += 1;
        if (i >= n) {
          return 0;
        }
        const e = text.charCodeAt(i);
        if (e >= 128 || !VALID_ESCAPE.has(e)) {
          return -1;
        }
        i += 1;
        if (e === 0x75) {
          for (let k = 0; k < 4; k += 1) {
            if (i >= n) {
              return 0;
            }
            if (!isHexDigit(text.charCodeAt(i))) {
              return -1;
            }
            i += 1;
          }
        }
        continue;
      }
      if (c < 0x20) {
        return -1;
      }
      i += 1;
    }
    return 0;
  };

  /** 跳过空白（严格 JSON 仅认空格/制表/回车/换行） */
  const skipSpace = (): void => {
    while (i < n && ' \t\r\n'.includes(text[i]!)) {
      i += 1;
    }
  };

  while (i < n) {
    skipSpace();
    if (i >= n) {
      break;
    }
    if (expect === Expect.End) {
      return 'invalid';
    }
    const c = text.charCodeAt(i);
    if (expect === Expect.Value) {
      if (c === LEFT_BRACE) {
        stack.push(true);
        expect = Expect.ObjKeyOrEnd;
        i += 1;
        continue;
      }
      if (c === LEFT_BRACKET) {
        stack.push(false);
        expect = Expect.ArrValueOrEnd;
        i += 1;
        continue;
      }
      if (c === QUOTE) {
        const r = scanString();
        if (r === 0) return 'prefix';
        if (r === -1) return 'invalid';
        expect = stack.length === 0 ? Expect.End : Expect.ObjCommaOrEnd;
        continue;
      }
      // info 字面量：逐字前缀匹配
      const word = ['true', 'false', 'null'].find((item) => text.startsWith(item, i));
      if (word) {
        i += word.length;
        expect = stack.length === 0 ? Expect.End : Expect.ObjCommaOrEnd;
        continue;
      }
      if (c !== 0x2d && !(c >= 0x30 && c <= 0x39)) {
        return 'invalid';
      }
      let j = i;
      if (text.charCodeAt(j) === 0x2d) {
        j += 1;
        if (j >= n) {
          return 'prefix';
        }
      }
      if (j < n && text.charCodeAt(j) === 0x30) {
        j += 1;
      } else if (j < n && text.charCodeAt(j) >= 0x31 && text.charCodeAt(j) <= 0x39) {
        while (j < n && text.charCodeAt(j) >= 0x30 && text.charCodeAt(j) <= 0x39) j += 1;
      } else {
        return 'invalid';
      }
      if (j < n && text.charCodeAt(j) === 0x2e) {
        j += 1;
        if (j >= n || text.charCodeAt(j) < 0x30 || text.charCodeAt(j) > 0x39) {
          return j >= n ? 'prefix' : 'invalid';
        }
        while (j < n && text.charCodeAt(j) >= 0x30 && text.charCodeAt(j) <= 0x39) j += 1;
      }
      if (j < n && (text.charCodeAt(j) === 0x65 || text.charCodeAt(j) === 0x45)) {
        j += 1;
        if (j < n && (text.charCodeAt(j) === 0x2b || text.charCodeAt(j) === 0x2d)) j += 1;
        if (j >= n || text.charCodeAt(j) < 0x30 || text.charCodeAt(j) > 0x39) {
          return j >= n ? 'prefix' : 'invalid';
        }
        while (j < n && text.charCodeAt(j) >= 0x30 && text.charCodeAt(j) <= 0x39) j += 1;
      }
      i = j;
      expect = stack.length === 0 ? Expect.End : Expect.ObjCommaOrEnd;
      continue;
    }
    if (expect === Expect.ObjKeyOrEnd) {
      if (c === 0x7d) {
        i += 1;
        stack.pop();
        expect = stack.length === 0 ? Expect.End : Expect.ObjCommaOrEnd;
        continue;
      }
      expect = Expect.ObjKey;
      continue;
    }
    if (expect === Expect.ObjKey) {
      if (c !== QUOTE) {
        return 'invalid';
      }
      const r = scanString();
      if (r === 0) return 'prefix';
      if (r === -1) return 'invalid';
      expect = Expect.ObjColon;
      continue;
    }
    if (expect === Expect.ObjColon) {
      if (c !== 0x3a) {
        return 'invalid';
      }
      i += 1;
      expect = Expect.Value;
      continue;
    }
    if (expect === Expect.ObjCommaOrEnd) {
      if (c === 0x7d) {
        i += 1;
        stack.pop();
        expect = stack.length === 0 ? Expect.End : Expect.ObjCommaOrEnd;
        continue;
      }
      if (c === 0x2c) {
        i += 1;
        skipSpace();
        expect = stack[stack.length - 1] ? Expect.ObjKey : Expect.ArrValueOrEnd;
        continue;
      }
      return 'invalid';
    }
    if (expect === Expect.ArrValueOrEnd) {
      // info 空数组收尾或首个元素入口
      if (c === 0x5d) {
        i += 1;
        stack.pop();
        expect = stack.length === 0 ? Expect.End : Expect.ObjCommaOrEnd;
        continue;
      }
      expect = Expect.Value;
      continue;
    }
    if (expect === Expect.ArrCommaOrEnd) {
      if (c === 0x5d) {
        i += 1;
        stack.pop();
        expect = stack.length === 0 ? Expect.End : Expect.ObjCommaOrEnd;
        continue;
      }
      if (c === 0x2c) {
        i += 1;
        skipSpace();
        expect = Expect.Value;
        continue;
      }
      return 'invalid';
    }
  }

  // info 期待值已终结且无未闭合容器 → 完整；否则仍可补全
  if (stack.length > 0) {
    return 'prefix';
  }
  if (expect === Expect.End) {
    skipSpace();
    return i >= n ? 'complete' : 'invalid';
  }
  return 'prefix';
}
