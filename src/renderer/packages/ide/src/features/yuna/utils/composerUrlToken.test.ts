import {
  MAX_URL_SUGGESTIONS,
  decodeUrlCompletionValue,
  extractInternalUrlContext,
  isDirectoryCompletionValue,
  scoreUrlCompletions,
  subsequenceMatch,
  subsequenceScore,
} from '../../../../../agent-chat/src/utils/composerUrlToken';

describe('extractInternalUrlContext', () => {
  it('提取光标前的 scheme:// 令牌', () => {
    expect(extractInternalUrlContext('see skill://alp')).toEqual({
      scheme: 'skill',
      query: 'alp',
      token: 'skill://alp',
    });
    expect(extractInternalUrlContext('skill://')).toEqual({ scheme: 'skill', query: '', token: 'skill://' });
  });

  it('knownSchemes 门禁：未注册 scheme 返回 null', () => {
    expect(extractInternalUrlContext('skill://alp', ['skill'])).not.toBeNull();
    expect(extractInternalUrlContext('skill://alp', ['cfg'])).toBeNull();
  });

  it('无边界（紧贴非边界字符）不识别', () => {
    expect(extractInternalUrlContext('_skill://alp')).toBeNull();
  });

  it('非 URL 文本返回 null', () => {
    expect(extractInternalUrlContext('just some text')).toBeNull();
  });
});

describe('subsequenceMatch / subsequenceScore', () => {
  it('子序列匹配', () => {
    expect(subsequenceMatch('alp', 'alpha')).toBe(true);
    expect(subsequenceMatch('xyz', 'alpha')).toBe(false);
    expect(subsequenceMatch('', 'anything')).toBe(true);
  });

  it('打分分层：精确 > 前缀 > 包含 > 子序列', () => {
    expect(subsequenceScore('alpha', 'alpha')).toBe(100);
    expect(subsequenceScore('alp', 'alpha')).toBe(80);
    expect(subsequenceScore('pha', 'alpha')).toBe(60);
    expect(subsequenceScore('apa', 'alpha')).toBeGreaterThan(0);
    expect(subsequenceScore('apa', 'alpha')).toBeLessThan(60);
    expect(subsequenceScore('zzz', 'alpha')).toBe(0);
  });
});

describe('isDirectoryCompletionValue / decodeUrlCompletionValue', () => {
  it('目录判定：trailing 斜杠', () => {
    expect(isDirectoryCompletionValue('sub/')).toBe(true);
    expect(isDirectoryCompletionValue('sub\\')).toBe(true);
    expect(isDirectoryCompletionValue('file.md')).toBe(false);
  });

  it('百分号解码匹配（非法编码原样返回）', () => {
    expect(decodeUrlCompletionValue('a%40b')).toBe('a@b');
    expect(decodeUrlCompletionValue('plain')).toBe('plain');
    expect(decodeUrlCompletionValue('%E0%A4%A')).toBe('%E0%A4%A');
  });
});

describe('scoreUrlCompletions', () => {
  it('按分值排序、拼接 scheme://、上限 25', () => {
    const ctx = { scheme: 'skill', query: 'alp', token: 'skill://alp' };
    const result = scoreUrlCompletions(ctx, [
      { value: 'alpine' },
      { value: 'alpha', description: 'A' },
      { value: 'zzz' },
    ]);
    expect(result?.prefix).toBe('skill://alp');
    // info 'alpha' 前缀命中(80) 高于 'alpine' 前缀(80)? 两者均前缀命中，保持稳定顺序；'zzz' 不匹配被过滤
    expect(result?.items.map((item) => item.value)).toEqual(['skill://alpine', 'skill://alpha']);
    expect(result?.items[1].description).toBe('A');
  });

  it('无匹配返回 null', () => {
    expect(scoreUrlCompletions({ scheme: 'skill', query: 'zzz', token: 'skill://zzz' }, [{ value: 'alpha' }])).toBeNull();
  });

  it('候选超过上限截断到 25', () => {
    const candidates = Array.from({ length: 40 }, (_, i) => ({ value: `item-${String(i).padStart(2, '0')}` }));
    const result = scoreUrlCompletions({ scheme: 'skill', query: '', token: 'skill://' }, candidates);
    expect(result?.items).toHaveLength(MAX_URL_SUGGESTIONS);
  });
});
