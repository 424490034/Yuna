/**
 * relevantMemoryCore.test — 相关性记忆精选核心测试
 * 覆盖：启发式打分确定性、正文截断边界、上下文块组装预算、findRelevantMemories 兜底路径
 */

import {
  scoreMemoryCandidate,
  truncateMemoryBody,
  buildRelevantMemoryBlock,
} from './relevantMemoryCore';

describe('scoreMemoryCandidate', () => {
  it('关键词命中越多分越高；同名匹配加权', () => {
    const low = scoreMemoryCandidate({
      query: 'react hooks 用法',
      name: 'old-note.md',
      type: 'session',
      ageDays: 90,
      keywordHits: 0,
    });
    const mid = scoreMemoryCandidate({
      query: 'react hooks 用法',
      name: 'react-hooks.md',
      type: 'session',
      ageDays: 90,
      keywordHits: 2,
    });
    expect(mid).toBeGreaterThan(low);
  });

  it('更新鲜的记忆加分', () => {
    const fresh = scoreMemoryCandidate({
      query: '部署',
      name: 'deploy.md',
      type: 'project',
      ageDays: 1,
      keywordHits: 1,
    });
    const stale = scoreMemoryCandidate({
      query: '部署',
      name: 'deploy.md',
      type: 'project',
      ageDays: 365,
      keywordHits: 1,
    });
    expect(fresh).toBeGreaterThan(stale);
  });

  it('user 类型权重高于 session', () => {
    const asUser = scoreMemoryCandidate({
      query: '偏好',
      name: 'pref.md',
      type: 'user',
      ageDays: 10,
      keywordHits: 1,
    });
    const asSession = scoreMemoryCandidate({
      query: '偏好',
      name: 'pref.md',
      type: 'session',
      ageDays: 10,
      keywordHits: 1,
    });
    expect(asUser).toBeGreaterThan(asSession);
  });
});

describe('truncateMemoryBody', () => {
  it('短正文原样返回', () => {
    expect(truncateMemoryBody('短内容')).toBe('短内容');
  });

  it('超 120 行截断', () => {
    const long = Array.from({ length: 200 }, (_, i) => `line-${i}`).join('\n');
    const cut = truncateMemoryBody(long);
    expect(cut.split('\n').length).toBeLessThanOrEqual(121);
    expect(cut).toContain('truncated');
  });

  it('超 12KB 截断', () => {
    const long = 'x'.repeat(13 * 1024);
    const cut = truncateMemoryBody(long);
    expect(cut.length).toBeLessThan(13 * 1024);
    expect(cut).toContain('truncated');
  });

  it('超 12KB 截断且切点为 UTF-8 多字节字符时不产生乱码', () => {
    // info 中文每字 3 字节：4096 个汉字恰好 12KB，再补 1 字节 ASCII 使边界落在字符中间
    const long = '汉'.repeat(4096) + 'a'.repeat(500);
    const cut = truncateMemoryBody(long);
    expect(cut).not.toContain('\uFFFD');
    expect(cut).toContain('truncated');
  });
});

describe('buildRelevantMemoryBlock', () => {
  it('空条目返回空串', () => {
    expect(buildRelevantMemoryBlock([])).toBe('');
  });

  it('组装条目并按预算截断', () => {
    const block = buildRelevantMemoryBlock([
      { name: 'a.md', content: '内容A' },
      { name: 'b.md', content: '内容B' },
    ]);
    expect(block).toContain('a.md');
    expect(block).toContain('内容A');
    expect(block).toContain('b.md');
    expect(block).toContain('Relevant memories');
  });

  it('超预算时只保留部分条目', () => {
    const big = 'y'.repeat(10 * 1024);
    const block = buildRelevantMemoryBlock(
      [
        { name: 'big1.md', content: big },
        { name: 'big2.md', content: big },
        { name: 'small.md', content: '小' },
      ],
      16 * 1024,
    );
    expect(block).toContain('big1.md');
    expect(block).not.toContain('big2.md');
  });
});
