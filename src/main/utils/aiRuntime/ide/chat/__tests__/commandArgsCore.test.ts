/**
 * 命令参数核心单测：引号感知分词、位置/切片占位替换与命令正文渲染门控
 */

import { parseCommandArgs, substituteArgs } from '../commandArgsCore';
import { renderCommandBody } from '../agentMessagePrepCore';

/** 判定文本是否含孤立代理项（截断产生的半字符） */
function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return true;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe('parseCommandArgs · 散文模式', () => {
  it('按空白切分并保留普通词元', () => {
    expect(parseCommandArgs('alpha beta gamma')).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('撇号按普通字符处理，不吞并后续正文', () => {
    expect(parseCommandArgs("don't stop")).toEqual(["don't", 'stop']);
  });

  it('参数起始或等号后的成对引号折叠为一个词元', () => {
    expect(parseCommandArgs('--model="model selector" tail')).toEqual([
      '--model=model selector',
      'tail',
    ]);
    expect(parseCommandArgs('"quoted phrase" tail')).toEqual(['quoted phrase', 'tail']);
  });
});

describe('parseCommandArgs · 严格模式', () => {
  it('按 shell 引号折叠词元', () => {
    expect(parseCommandArgs('"hello world" plain', { strict: true })).toEqual([
      'hello world',
      'plain',
    ]);
  });

  it('反斜杠转义空白', () => {
    expect(parseCommandArgs('a\\ b', { strict: true })).toEqual(['a b']);
  });

  it('未闭合引号报错', () => {
    expect(() => parseCommandArgs('"abc', { strict: true })).toThrow(/引号未闭合/);
  });

  it('结尾反斜杠报错', () => {
    expect(() => parseCommandArgs('abc\\', { strict: true })).toThrow(/转义不完整/);
  });
});

describe('substituteArgs · 位置与全量占位', () => {
  it('按序替换位置参数，缺参替换为空串', () => {
    expect(substituteArgs('$1 + $2 + $3', ['a', 'b'])).toBe('a + b + ');
  });

  it('$@ 与 $ARGUMENTS 替换为全量参数', () => {
    expect(substituteArgs('$@ | $ARGUMENTS', ['a', 'b'])).toBe('a b | a b');
  });

  it('替换结果不再次递归替换', () => {
    expect(substituteArgs('$1', ['$2', 'x'])).toBe('$2');
  });
});

describe('substituteArgs · 切片边界', () => {
  it('起始位不足 1 或越界时替换为空串', () => {
    expect(substituteArgs('$@[0]', ['a', 'b'])).toBe('');
    expect(substituteArgs('$@[9:1]', ['a', 'b'])).toBe('');
  });

  it('仅给起始位时取到末尾', () => {
    expect(substituteArgs('$@[2]', ['a', 'b', 'c', 'd'])).toBe('b c d');
    expect(substituteArgs('$@[2:]', ['a', 'b', 'c', 'd'])).toBe('b c d');
  });

  it('起始位加长度按切片截取，长度非正则替换为空串', () => {
    expect(substituteArgs('$@[2:2]', ['a', 'b', 'c', 'd'])).toBe('b c');
    expect(substituteArgs('$@[2:0]', ['a', 'b', 'c', 'd'])).toBe('');
  });
});

describe('renderCommandBody · 位置占位门控', () => {
  it('未启用位置占位时保留字面 $1 并只替换整串宏', () => {
    expect(renderCommandBody('run $1 with $ARGUMENTS', 'a b')).toBe('run $1 with a b');
  });

  it('启用位置占位后替换 $1/$2 与切片宏', () => {
    expect(renderCommandBody('run $1 and $2', 'a b', { positional: true })).toBe('run a and b');
    expect(renderCommandBody('take $@[2:2]', 'a b c', { positional: true })).toBe('take b c');
  });

  it('模板变量宏在两种模式下都按整串填充', () => {
    expect(renderCommandBody('{{args}} / {{input}}', 'x y')).toBe('x y / x y');
    expect(renderCommandBody('{{args}} / {{input}}', 'x y', { positional: true })).toBe(
      'x y / x y',
    );
  });
});

describe('命令参数 · Unicode 码点安全', () => {
  it('CJK 与 emoji 词元按空白正确切分', () => {
    expect(parseCommandArgs('🍎苹果 你好')).toEqual(['🍎苹果', '你好']);
    expect(parseCommandArgs('"表情 😀" 你好')).toEqual(['表情 😀', '你好']);
  });

  it('位置参数替换保留 CJK 与 emoji', () => {
    expect(substituteArgs('第 $1 项：$2', ['🍎苹果', '👨‍👩‍👧家庭'])).toBe(
      '第 🍎苹果 项：👨‍👩‍👧家庭',
    );
  });

  it('切片按参数位计算，不按 UTF-16 截断 emoji', () => {
    expect(substituteArgs('$@[2:2]', ['😀', '😃', '😄'])).toBe('😃 😄');
  });

  it('模板组合字符替换后不产生半字符', () => {
    const output = substituteArgs('e\u0301 $1', ['x😀']);
    expect(output).toBe('e\u0301 x😀');
    expect(hasLoneSurrogate(output)).toBe(false);
  });

  it('renderCommandBody 位置占位保留 emoji 且不产生孤立代理项', () => {
    const output = renderCommandBody('run $1 / $@', '😀 🍎', { positional: true });
    expect(output).toBe('run 😀 / 😀 🍎');
    expect(hasLoneSurrogate(output)).toBe(false);
  });
});
