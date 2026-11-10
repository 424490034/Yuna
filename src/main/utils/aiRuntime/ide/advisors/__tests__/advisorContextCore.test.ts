/**
 * advisorContextCore 单测 — 上下文块装配与提示拼接
 */

import {
  buildAdvisorProjectContextBlock,
  composeAdvisorSystemPrompt,
  truncateUtf8,
} from '../advisorContextCore';

describe('truncateUtf8', () => {
  it('不超限原样返回', () => {
    expect(truncateUtf8('abc', 10)).toBe('abc');
  });

  it('按字节截断且不产生替换字符', () => {
    const text = '审查'.repeat(10);
    const clipped = truncateUtf8(text, 7);
    expect(Buffer.byteLength(clipped, 'utf8')).toBeLessThanOrEqual(7);
    expect(clipped).not.toContain('\uFFFD');
  });
});

describe('buildAdvisorProjectContextBlock', () => {
  it('无有效文件返回空串', () => {
    expect(buildAdvisorProjectContextBlock([])).toBe('');
    expect(buildAdvisorProjectContextBlock([{ path: '', content: 'x' }])).toBe('');
    expect(buildAdvisorProjectContextBlock([{ path: 'AGENTS.md', content: '  ' }])).toBe('');
  });

  it('渲染路径与内容并包裹标记', () => {
    const block = buildAdvisorProjectContextBlock([
      { path: 'AGENTS.md', content: '必须审查' },
      { path: '.yuna/rules/review.md', content: '只读' },
    ]);
    expect(block).toContain('<project-context>');
    expect(block).toContain('### AGENTS.md');
    expect(block).toContain('必须审查');
    expect(block).toContain('### .yuna/rules/review.md');
    expect(block).toContain('</project-context>');
  });

  it('遵守总字节预算', () => {
    const block = buildAdvisorProjectContextBlock(
      [
        { path: 'a.md', content: 'a'.repeat(100) },
        { path: 'b.md', content: 'b'.repeat(100) },
      ],
      40,
    );
    expect(Buffer.byteLength(block, 'utf8')).toBeLessThanOrEqual(40 + 128);
    expect(block).not.toContain('b.md');
  });
});

describe('composeAdvisorSystemPrompt', () => {
  it('按顺序拼接非空段', () => {
    expect(
      composeAdvisorSystemPrompt({
        base: 'BASE',
        globalInstructions: ' GLOBAL ',
        entryInstructions: '',
        contextBlock: 'CTX',
      }),
    ).toBe('BASE\n\nGLOBAL\n\nCTX');
  });

  it('全空返回空串', () => {
    expect(composeAdvisorSystemPrompt({ base: '  ' })).toBe('');
  });
});
