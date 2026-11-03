/**
 * findCore 纯算法单测：查询词法化、IDF 加权、文件排序、分窗打分与摘要提取。
 * 全部为纯函数断言，不依赖文件系统。
 */

import {
  clipFindBytes,
  countOccurrences,
  findFileScore,
  findIdf,
  findKeywords,
  findKeywordsFromQuery,
  findWindows,
  rankFindFiles,
  selectFindWindows,
  snippetFromWindow,
  splitFindLines,
  stemFindToken,
  stripFindLineTag,
} from '../findCore';

describe('countOccurrences', () => {
  it('统计非重叠出现次数', () => {
    expect(countOccurrences('aaaa', 'aa')).toBe(2);
    expect(countOccurrences('abcabc', 'abc')).toBe(2);
  });

  it('空 needle 记 0', () => {
    expect(countOccurrences('abc', '')).toBe(0);
  });
});

describe('stemFindToken', () => {
  it('去掉常见屈折后缀', () => {
    expect(stemFindToken('spawned')).toBe('spawn');
    expect(stemFindToken('compacting')).toBe('compact');
    expect(stemFindToken('tokens')).toBe('token');
  });

  it('词干过短时保留原词', () => {
    expect(stemFindToken('used')).toBe('used');
    expect(stemFindToken('beds')).toBe('beds');
  });
});

describe('findKeywordsFromQuery', () => {
  it('去掉停用词与纯数字，保留实现相关词', () => {
    const keywords = findKeywordsFromQuery('how does the grep tool handle 404 retries');
    expect(keywords).toContain('grep');
    expect(keywords).toContain('handle');
    // info retries 经轻量词干化落到 retri（与屈折形式共享子串）
    expect(keywords).toContain('retri');
    expect(keywords).not.toContain('the');
    expect(keywords).not.toContain('how');
    expect(keywords).not.toContain('404');
  });

  it('引号短语整体保留为一个关键词', () => {
    const keywords = findKeywordsFromQuery('find the "Interactive Gate" helper');
    expect(keywords).toContain('interactive gate');
  });

  it('相同词干只保留一个', () => {
    const keywords = findKeywordsFromQuery('spawn spawned spawning');
    expect(keywords.filter((keyword) => keyword === 'spawn')).toHaveLength(1);
  });

  it('全为停用词的查询返回空数组', () => {
    expect(findKeywordsFromQuery('how does the file do that')).toEqual([]);
  });
});

describe('findKeywords', () => {
  it('合并调用方显式关键词并小写去重', () => {
    const keywords = findKeywords('grep 重试逻辑', ['GrepRetry', 'grep']);
    expect(keywords).toContain('grepretry');
    expect(keywords.filter((keyword) => keyword === 'grep')).toHaveLength(1);
  });
});

describe('findIdf', () => {
  it('稀有词权重高于常见词，并夹在 [0.5, 6]', () => {
    const perFileCounts = new Map<string, number[]>([
      ['a.ts', [1, 1]],
      ['b.ts', [1, 0]],
      ['c.ts', [1, 0]],
      ['d.ts', [1, 0]],
    ]);
    const weights = findIdf({
      keywords: ['common', 'rare'],
      perFileCounts,
      filesScanned: 4,
    });
    expect(weights[1]).toBeGreaterThan(weights[0] ?? 0);
    expect(weights[0]).toBeGreaterThanOrEqual(0.5);
    expect(weights[1]).toBeLessThanOrEqual(6);
  });
});

describe('findFileScore', () => {
  it('路径命中关键词高于仅在正文命中', () => {
    const inPath = findFileScore({
      counts: [1],
      weights: [1],
      rel: 'src/grepTool.ts',
      keywords: ['greptool'],
    });
    const notInPath = findFileScore({
      counts: [1],
      weights: [1],
      rel: 'src/other.ts',
      keywords: ['greptool'],
    });
    expect(inPath).toBeGreaterThan(notInPath);
  });

  it('词频按 log 压缩，避免超大文件线性压过紧凑实现', () => {
    const many = findFileScore({
      counts: [1000],
      weights: [1],
      rel: 'src/huge.ts',
      keywords: ['x'],
    });
    const few = findFileScore({ counts: [2], weights: [1], rel: 'src/small.ts', keywords: ['x'] });
    expect(many / few).toBeLessThan(10);
  });

  /** 概念覆盖度：同等总频次下，覆盖更多查询概念的文件必须排在单概念堆频次之前 */
  it('同等总频次下覆盖更多概念的文件得分更高', () => {
    const keywords = ['alpha', 'beta', 'gamma'];
    // info 两文件总出现次数都是 9，区别只在是否摊到多个概念上
    const concentrated = findFileScore({
      counts: [9, 0, 0],
      weights: [1, 1, 1],
      rel: 'src/concentrated.ts',
      keywords,
    });
    const spread = findFileScore({
      counts: [3, 3, 3],
      weights: [1, 1, 1],
      rel: 'src/spread.ts',
      keywords,
    });
    expect(spread).toBeGreaterThan(concentrated);
  });

  /** 生成物/第三方树只降权不排除：全仓只有这里命中时仍必须能返回 */
  it('生成物路径被降权但仍保留正分', () => {
    const normal = findFileScore({
      counts: [5],
      weights: [1],
      rel: 'src/app/mod.ts',
      keywords: ['needle'],
    });
    const damped = findFileScore({
      counts: [5],
      weights: [1],
      rel: 'public/vendor.js',
      keywords: ['needle'],
    });
    expect(damped).toBeLessThan(normal);
    expect(damped).toBeGreaterThan(0);
  });

  /** 零命中文件不产生得分（候选集不塞入无关文件） */
  it('零计数返回 0', () => {
    expect(
      findFileScore({ counts: [0], weights: [3], rel: 'src/a.ts', keywords: ['needle'] }),
    ).toBe(0);
  });
});

describe('rankFindFiles', () => {
  it('按得分降序返回候选并遵守上限', () => {
    const perFileCounts = new Map<string, number[]>([
      ['a.ts', [5]],
      ['b.ts', [1]],
      ['c.ts', [9]],
      ['d.ts', [0]],
    ]);
    const ranked = rankFindFiles({
      keywords: ['target'],
      perFileCounts,
      filesScanned: 4,
      limit: 2,
    });
    expect(ranked.map((entry) => entry.rel)).toEqual(['c.ts', 'a.ts']);
  });

  it('零命中文件不进入候选', () => {
    const perFileCounts = new Map<string, number[]>([['a.ts', [0]]]);
    expect(
      rankFindFiles({ keywords: ['target'], perFileCounts, filesScanned: 1, limit: 10 }),
    ).toEqual([]);
  });
});

describe('findWindows', () => {
  it('按字节上限切窗并带真实行号', () => {
    const text = Array.from({ length: 10 }, (_, index) => `line ${index + 1} target`).join('\n');
    const windows = findWindows({
      text,
      windowBytes: 60,
      keywords: ['target'],
      weights: [1],
    });
    expect(windows.length).toBeGreaterThan(1);
    expect(windows[0]?.start).toBe(1);
    expect(windows[windows.length - 1]?.end).toBe(10);
    // info 每个窗口都有正得分（每行都含关键词）
    expect(windows.every((window) => window.score > 0)).toBe(true);
  });

  it('关键词密集的窗口得分更高', () => {
    const text = ['target', 'target target target', 'nothing here', 'nothing here'].join('\n');
    const windows = findWindows({
      text,
      windowBytes: 30,
      keywords: ['target'],
      weights: [1],
    });
    expect(windows.length).toBeGreaterThan(1);
    const best = windows.reduce((previous, current) =>
      current.score > previous.score ? current : previous,
    );
    expect(best.start).toBe(2);
  });
});

describe('selectFindWindows', () => {
  it('超出上限时保留得分最高的窗口，并按行号升序返回', () => {
    const windows = [
      { start: 1, end: 5, text: '', score: 0.1 },
      { start: 6, end: 10, text: '', score: 9 },
      { start: 11, end: 15, text: '', score: 5 },
    ];
    const selected = selectFindWindows({ windows, limit: 2 });
    expect(selected.map((window) => window.start)).toEqual([6, 11]);
  });

  it('全零分时均匀取样而不是只取文件开头', () => {
    const windows = Array.from({ length: 5 }, (_, index) => ({
      start: index + 1,
      end: index + 1,
      text: '',
      score: 0,
    }));
    const selected = selectFindWindows({ windows, limit: 3 });
    expect(selected).toHaveLength(3);
    expect(selected.map((window) => window.start)).toEqual([1, 3, 5]);
  });
});

describe('snippetFromWindow', () => {
  it('挑出关键词权重最高的一行并剥掉行号标签', () => {
    const snippet = snippetFromWindow({
      window: {
        start: 10,
        end: 12,
        text: 'L10| const a = 1;\nL11| function handleRetry() { retry(); }\nL12| }\n',
        score: 2,
      },
      keywords: ['retry'],
      weights: [1],
      maxChars: 80,
    });
    expect(snippet.startsWith('function handleRetry')).toBe(true);
    expect(snippet).not.toContain('L11|');
  });

  it('超长行按字符上限截断', () => {
    const snippet = snippetFromWindow({
      window: {
        start: 1,
        end: 1,
        text: `L1| ${'x'.repeat(50)} retry\n`,
        score: 1,
      },
      keywords: ['retry'],
      weights: [1],
      maxChars: 10,
    });
    expect(snippet).toBe(`${'x'.repeat(10)}…`);
  });
});

describe('文本工具', () => {
  it('splitFindLines 去掉 CR 且末尾换行不产生空行', () => {
    expect(splitFindLines('a\r\nb\n')).toEqual(['a', 'b']);
    expect(splitFindLines('')).toEqual([]);
  });

  it('clipFindBytes 不切断多字节码点', () => {
    expect(clipFindBytes('中文测试', 4)).toBe('中');
  });

  it('stripFindLineTag 仅剥离匹配的行号标签', () => {
    expect(stripFindLineTag('L7| body', 7)).toBe('body');
    expect(stripFindLineTag('L8| body', 7)).toBe('L8| body');
  });
});
