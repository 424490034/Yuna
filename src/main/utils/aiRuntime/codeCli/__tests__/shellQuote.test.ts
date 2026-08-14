// info shell 引用与转义 helper 测试

import { escapeBatchText, escapeForDoubleQuotes, isShellSafeModelId, posixQuote } from '../shellQuote';

describe('posixQuote', () => {
  it('包裹为单引号 token 并转义内嵌单引号', () => {
    expect(posixQuote("a'b")).toBe("'a'\\''b'");
  });

  it('普通字符串原样包裹', () => {
    expect(posixQuote('plain')).toBe("'plain'");
  });
});

describe('escapeForDoubleQuotes', () => {
  it('转义反斜杠/双引号/美元符/反引号', () => {
    expect(escapeForDoubleQuotes('a"b\\c$d`e')).toBe('a\\"b\\\\c\\$d\\`e');
  });
});

describe('escapeBatchText', () => {
  it('转义 cmd 元字符与换行', () => {
    const out = escapeBatchText('100% & | > < " ^ \r\nnext');
    expect(out).toContain('%%');
    expect(out).toContain('^&');
    expect(out).toContain('^|');
    expect(out).toContain('^>');
    expect(out).toContain('^<');
    expect(out).toContain('""');
    expect(out).toContain('^^');
    expect(out).not.toContain('\n');
    expect(out).not.toContain('\r');
  });

  it('空字符串返回空', () => {
    expect(escapeBatchText('')).toBe('');
  });
});

describe('isShellSafeModelId', () => {
  it('接受合法模型 id（含冒号冒点）', () => {
    expect(isShellSafeModelId('claude-sonnet-4-20250514:abc')).toBe(true);
    expect(isShellSafeModelId('gemini-2.5-pro:openai@123')).toBe(true);
  });

  it('拒绝含 shell 元字符的模型 id', () => {
    expect(isShellSafeModelId('x; rm -rf')).toBe(false);
    expect(isShellSafeModelId('a b')).toBe(false);
    expect(isShellSafeModelId('$(whoami)')).toBe(false);
  });
});
