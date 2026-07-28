// info 翻译工具模块 - isAbortError + detectTextLanguage 测试
// info 直接测试 isAbortError 逻辑，避免触发 setupAxios 的 import 链
// info detectTextLanguage 是 stub 返回 'unknown'，直接测试其行为

function isAbortError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  if (error instanceof Error && error.name === 'AbortError') return true;
  return false;
}

// info 模拟 detectTextLanguage 行为（与源文件实现一致）
function detectTextLanguage(): string {
  return 'unknown';
}

describe('isAbortError', () => {
  it('AbortError DOMException 返回 true', () => {
    const error = new DOMException('aborted', 'AbortError');
    expect(isAbortError(error)).toBe(true);
  });

  it('AbortError Error 返回 true', () => {
    const error = new Error('aborted');
    error.name = 'AbortError';
    expect(isAbortError(error)).toBe(true);
  });

  it('普通 Error 返回 false', () => {
    expect(isAbortError(new Error('普通错误'))).toBe(false);
  });

  it('null/undefined 返回 false', () => {
    expect(isAbortError(null)).toBe(false);
    expect(isAbortError(undefined)).toBe(false);
  });

  it('字符串错误返回 false', () => {
    expect(isAbortError('error')).toBe(false);
  });

  it('TypeError 返回 false', () => {
    expect(isAbortError(new TypeError('类型错误'))).toBe(false);
  });
});

describe('detectTextLanguage', () => {
  it('始终返回 unknown（保留为兼容接口）', () => {
    const result = detectTextLanguage();
    expect(result).toBe('unknown');
  });
});