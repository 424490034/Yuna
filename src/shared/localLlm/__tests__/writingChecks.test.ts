/**
 * 写作检查回复解析测试。
 */
import { CHECK_SCHEMA, checkTextHash, parseWritingCheckReply } from '../writingChecks';

describe('writingChecks', () => {
  it('解析 findings JSON，过滤空 quote/problem 并限制类型', () => {
    const raw = JSON.stringify({
      findings: [
        {
          type: 'continuity',
          quote: 'the blue key',
          problem: 'She lost the key.',
          conflictsWith: 'state before',
          suggestion: 'Remove it.',
        },
        { type: 'unknown', quote: '', problem: 'empty quote' },
        { type: 'unknown', quote: 'x', problem: 'bad type' },
      ],
    });
    const findings = parseWritingCheckReply(raw);
    expect(findings).toHaveLength(2);
    expect(findings[0]).toMatchObject({ type: 'continuity', quote: 'the blue key' });
    expect(findings[1].type).toBe('other');
  });

  it('接受代码围栏并处理无法解析的回复', () => {
    const fenced = '```json\n{"findings":[]}\n```';
    expect(parseWritingCheckReply(fenced)).toEqual([]);
    expect(parseWritingCheckReply('not json')).toEqual([]);
    expect(CHECK_SCHEMA.required).toEqual(['findings']);
  });

  it('文本指纹稳定且随文本变化', () => {
    expect(checkTextHash('abc')).toBe(checkTextHash('abc'));
    expect(checkTextHash('abc')).not.toBe(checkTextHash('abd'));
  });
});
