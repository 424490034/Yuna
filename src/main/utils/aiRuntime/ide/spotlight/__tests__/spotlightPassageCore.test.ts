/**
 * Spotlight 源码片段测试：空结果、长行裁剪、跨行邻接合并、重叠窗口去重与 CRLF。
 */

import { buildSpotlightPassage } from '../spotlightPassageCore';

describe('buildSpotlightPassage 空结果', () => {
  it('空内容或空查询返回 null', () => {
    expect(buildSpotlightPassage({ content: '', query: 'auth' })).toBeNull();
    expect(buildSpotlightPassage({ content: 'const auth = 1;', query: '   ' })).toBeNull();
  });

  it('查询词未在内容中命中返回 null', () => {
    expect(buildSpotlightPassage({ content: 'const value = 1;', query: 'auth' })).toBeNull();
  });
});

describe('buildSpotlightPassage 上下文与行号', () => {
  it('命中行保留前后邻接上下文', () => {
    const content = ['alpha', 'beta', 'const auth = 1;', 'delta', 'epsilon'].join('\n');

    const passage = buildSpotlightPassage({ content, query: 'auth', contextLines: 1 });

    expect(passage).not.toBeNull();
    expect(passage?.startLine).toBe(2);
    expect(passage?.endLine).toBe(4);
    expect(passage?.hitLines).toEqual([3]);
    expect(passage?.text).toBe(['beta', 'const auth = 1;', 'delta'].join('\n'));
    expect(passage?.clipped).toBe(false);
  });

  it('窗口越过文件边界时收敛到有效行', () => {
    const content = ['const auth = 1;', 'tail'].join('\n');

    const passage = buildSpotlightPassage({ content, query: 'auth', contextLines: 5 });

    expect(passage?.startLine).toBe(1);
    expect(passage?.endLine).toBe(2);
  });
});

describe('buildSpotlightPassage 跨行邻接与去重', () => {
  it('相邻命中行合并为同一片段且行号不重复', () => {
    const content = ['head', 'const auth = 1;', 'return auth;', 'tail'].join('\n');

    const passage = buildSpotlightPassage({ content, query: 'auth', contextLines: 1 });

    expect(passage?.startLine).toBe(1);
    expect(passage?.endLine).toBe(4);
    expect(passage?.hitLines).toEqual([2, 3]);
    expect(passage?.text.split('\n')).toHaveLength(4);
  });

  it('重叠上下文窗口合并后文本不重复', () => {
    const content = ['l1', 'l2', 'auth a', 'l4', 'auth b', 'l6', 'l7'].join('\n');

    const passage = buildSpotlightPassage({ content, query: 'auth', contextLines: 2 });

    expect(passage?.startLine).toBe(1);
    expect(passage?.endLine).toBe(7);
    expect(passage?.hitLines).toEqual([3, 5]);
    expect(passage?.text.split('\n')).toEqual(['l1', 'l2', 'auth a', 'l4', 'auth b', 'l6', 'l7']);
  });

  it('多个不相邻簇取命中最多的一簇', () => {
    const content = ['bi auth', 'x', 'y', 'auth auth', 'auth auth', 'z'].join('\n');

    const passage = buildSpotlightPassage({ content, query: 'auth', contextLines: 0 });

    expect(passage?.startLine).toBe(4);
    expect(passage?.endLine).toBe(5);
  });
});

describe('buildSpotlightPassage 长片段与格式', () => {
  it('超长单行按上限裁剪并标记 clipped', () => {
    const longLine = `auth ${'x'.repeat(5000)}`;

    const passage = buildSpotlightPassage({
      content: [longLine, 'tail'].join('\n'),
      query: 'auth',
      contextLines: 0,
      maxLineLength: 80,
    });

    expect(passage).not.toBeNull();
    expect(passage?.clipped).toBe(true);
    expect(passage?.text.split('\n')[0]?.length).toBe(80);
  });

  it('CRLF 内容统一为 LF 输出', () => {
    const content = 'head\r\nconst auth = 1;\r\ntail\r\n';

    const passage = buildSpotlightPassage({ content, query: 'auth', contextLines: 1 });

    expect(passage?.text).toBe(['head', 'const auth = 1;', 'tail'].join('\n'));
    expect(passage?.text).not.toContain('\r');
  });

  it('片段行数受 maxLines 限制且保留命中行', () => {
    const lines = Array.from({ length: 40 }, (_, index) => (index === 20 ? 'auth here' : `line ${index}`));

    const passage = buildSpotlightPassage({
      content: lines.join('\n'),
      query: 'auth',
      contextLines: 20,
      maxLines: 5,
    });

    expect(passage).not.toBeNull();
    expect(passage!.endLine - passage!.startLine + 1).toBe(5);
    expect(passage!.hitLines).toContain(21);
  });
});
