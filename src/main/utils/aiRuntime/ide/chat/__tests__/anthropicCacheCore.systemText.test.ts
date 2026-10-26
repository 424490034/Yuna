/**
 * renderCacheSystemText 测试。
 * 覆盖：字符串直通、system blocks 数组按序拼接、非文本块过滤、空数组。
 */
import { createHash } from 'node:crypto';
import { renderCacheSystemText, type CacheBreakpointMessage } from '../anthropicCacheCore';

describe('renderCacheSystemText', () => {
  it('字符串原样返回', () => {
    expect(renderCacheSystemText('系统提示')).toBe('系统提示');
    expect(renderCacheSystemText('')).toBe('');
  });

  it('system blocks 数组按序拼接为文本', () => {
    const blocks: CacheBreakpointMessage[] = [
      { role: 'system', content: '缓存头正文' },
      { role: 'system', content: '动态尾正文' },
    ];
    expect(renderCacheSystemText(blocks)).toBe('缓存头正文\n\n动态尾正文');
  });

  it('非字符串 content 的块被过滤（不产出 undefined 拼接）', () => {
    const blocks: CacheBreakpointMessage[] = [
      { role: 'system', content: '有效正文' },
      { role: 'system', content: { nested: true } },
      { role: 'system', content: '' },
    ];
    expect(renderCacheSystemText(blocks)).toBe('有效正文');
  });

  it('空数组返回空串', () => {
    expect(renderCacheSystemText([])).toBe('');
  });

  it('数组形态喂给 hash.update 不再触发 ERR_INVALID_ARG_TYPE（回归护栏）', () => {
    const blocks: CacheBreakpointMessage[] = [
      { role: 'system', content: '正文 A' },
      { role: 'system', content: '正文 B' },
    ];
    const text = renderCacheSystemText(blocks);
    expect(() => createHash('sha1').update(text)).not.toThrow();
  });
});
