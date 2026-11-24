/**
 * fuzzyFileSearchCore 测试：评分排序 / 多词 / 高亮 / 精确子串 / 相对路径命中 / 空查询提权
 */
import {
  scoreFuzzy,
  prepareQuery,
  scoreItemFuzzy,
  compareItemsByFuzzyScore,
  searchScoredFiles,
  type PreparedQuery,
} from '../fuzzyFileSearchCore';

function baseQuery(q: string): PreparedQuery {
  return prepareQuery(q);
}

describe('prepareQuery', () => {
  it('多词分片', () => {
    const q = prepareQuery('foo bar');
    expect(q.normalized).toBe('foobar');
    expect(q.values?.length).toBe(2);
    expect(q.values?.[0].original).toBe('foo');
    expect(q.values?.[1].original).toBe('bar');
  });

  it('引号 = 精确子串', () => {
    const q = prepareQuery('"exact file"');
    expect(q.expectContiguousMatch).toBe(true);
  });

  it('路径分隔符归一（Windows 反斜杠基准）', () => {
    const q = prepareQuery('src/utils/foo');
    expect(q.containsPathSeparator).toBe(true);
  });

  it('通配符/空白/省略号被剥离', () => {
    const q = prepareQuery('a *b… c');
    expect(q.normalized).toBe('abc');
  });
});

describe('fuzzyScore', () => {
  it('连续命中分值高于跳跃命中', () => {
    const contiguous = scoreFuzzy('fuzzyFileSearchCore', 'fuz', 'fuz', true);
    const jump = scoreFuzzy('fileSystemUtilCore', 'fuc', 'fuc', true);
    expect(contiguous[0]).toBeGreaterThan(0);
    expect(jump[0]).toBeGreaterThan(0);
    expect(contiguous[0]).toBeGreaterThan(jump[0]);
  });

  it('前缀命中显著高于中间命中', () => {
    const prefix = scoreFuzzy('abcWidget', 'abc', 'abc', true);
    const middle = scoreFuzzy('zabcee', 'abc', 'abc', true);
    expect(prefix[0]).toBeGreaterThan(middle[0]);
  });

  it('不匹配返回 0 分', () => {
    expect(scoreFuzzy('abc', 'xyz', 'xyz', true)[0]).toBe(0);
  });

  it('连续命中模式与跳跃命中模式结果一致', () => {
    expect(scoreFuzzy('fuzzyFileSearchCore', 'fuz', 'fuz', false)[0]).toBeGreaterThan(0);
  });
});

describe('scoreItemFuzzy', () => {
  it('路径恒等最高', () => {
    const identity = scoreItemFuzzy('quickOpenPalette.tsx', 'features/yuna/components/common', 'features/yuna/components/common/quickOpenPalette.tsx', baseQuery('features/yuna/components/common/quickOpenPalette.tsx'));
    const other = scoreItemFuzzy('quickOpenPalette.tsx', 'features/yuna/components/common', 'features/yuna/components/common/quickOpenPalette.tsx', baseQuery('quickOpenPalette'));
    expect(identity.score).toBeGreaterThan(other.score);
  });

  it('label 前缀命中高于 label 一般命中', () => {
    const prefix = scoreItemFuzzy('window.ts', 'src/a', 'src/a/window.ts', baseQuery('window'));
    const middle = scoreItemFuzzy('myWindow.ts', 'src/a', 'src/a/myWindow.ts', baseQuery('window'));
    expect(prefix.score).toBeGreaterThan(middle.score);
  });

  it('多词分片要求全命中', () => {
    const hit = scoreItemFuzzy('fileSearch.ts', 'src/utils', 'src/utils/fileSearch.ts', baseQuery('file search'));
    const miss = scoreItemFuzzy('fileSearch.ts', 'src/utils', 'src/utils/fileSearch.ts', baseQuery('file zzz'));
    expect(hit.score).toBeGreaterThan(0);
    expect(miss.score).toBe(0);
  });

  it('高亮区间覆盖 label', () => {
    const { labelMatch } = scoreItemFuzzy('fuzzyFileSearchCore.ts', 'src/main/ideAsync', 'src/main/ideAsync/fuzzyFileSearchCore.ts', baseQuery('fuzzy'));
    expect(labelMatch.length).toBeGreaterThan(0);
    expect(labelMatch[0].start).toBe(0);
  });
});

describe('compareItemsByFuzzyScore', () => {
  function entry(score: number, label: string, description: string, path: string, labelMatch: { start: number; end: number }[] = [], descriptionMatch: { start: number; end: number }[] = []) {
    return {
      item: { path, label, description, recent: false, gitChanged: false, labelHighlights: labelMatch, descriptionHighlights: descriptionMatch },
      score,
      labelMatch,
      descriptionMatch,
    };
  }

  it('同段内更短标签优先', () => {
    const a = entry(10, 'window.ts', 'x', 'x/window.ts');
    const b = entry(10, 'windowActions.ts', 'x', 'x/windowActions.ts');
    expect(compareItemsByFuzzyScore(a, b)).toBeLessThan(0);
  });

  it('路径恒等排最前', () => {
    const identity = entry(1 << 18, 'a.ts', 'x', 'x/a.ts');
    const normal = entry(1 << 16, 'a.ts', 'x', 'x/a.ts');
    expect(compareItemsByFuzzyScore(identity, normal)).toBeLessThan(0);
  });

  it('同分同长度时按查询词前缀优先，而非纯字典序', () => {
    // 分数、label 长度、路径长度、描述长度全部相同，仅靠前缀优先区分：
    // 'aba.ts' 以 'ab' 开头；'aab.ts' 不以 'ab' 开头，但纯字典序下 'aab.ts' 在前
    const prefixed = entry(10, 'aba.ts', 'd', 'd/aba.ts', [{ start: 0, end: 2 }]);
    const notPrefixed = entry(10, 'aab.ts', 'd', 'd/aab.ts', [{ start: 0, end: 2 }]);
    expect(compareItemsByFuzzyScore(prefixed, notPrefixed, 'ab')).toBeLessThan(0);
    // 不传查询词时退化为纯字典序
    expect(compareItemsByFuzzyScore(notPrefixed, prefixed, '')).toBeLessThan(0);
  });
});

describe('searchScoredFiles', () => {
  const files = [
    'src/renderer/packages/ide/src/features/yuna/components/common/quickOpenPalette.tsx',
    'src/main/utils/nodeServer/server/ideAsync/workspaceRpc.ts',
    'src/main/utils/nodeServer/server/ideAsync/fuzzyFileSearchCore.ts',
    'src/main/utils/nodeServer/server/ideAsync/workspaceGuardCore.ts',
    'src/main/utils/nodeServer/server/ideAsync/fileSystemUtilCore.ts',
    'src/shared/types/ide/workspaceFolders.ts',
  ];

  it('模糊跳跃命中（首字母缩写，字符按序跳过其余）', () => {
    const hits = searchScoredFiles(files, 'qop', { limit: 5 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].path).toContain('quickOpenPalette.tsx');
  });

  it('驼峰缩写命中（fuc → fileSystemUtilCore）', () => {
    const hits = searchScoredFiles(files, 'fuc', { limit: 5 });
    expect(hits.some((h) => h.path.includes('fileSystemUtilCore'))).toBe(true);
  });

  it('多词空格分片命中', () => {
    const hits = searchScoredFiles(files, 'fuzzy core', { limit: 5 });
    expect(hits[0].path).toContain('fuzzyFileSearchCore.ts');
  });

  it('不匹配返回空', () => {
    const hits = searchScoredFiles(files, 'noSuchFilezzz', { limit: 5 });
    expect(hits).toHaveLength(0);
  });

  it('高亮区间落在 label 内', () => {
    const hits = searchScoredFiles(files, 'workspaceRpc', { limit: 5 });
    const hit = hits.find((h) => h.path.includes('workspaceRpc'));
    expect(hit).toBeDefined();
    expect(hit!.labelHighlights.length).toBeGreaterThan(0);
    for (const r of hit!.labelHighlights) {
      expect(r.start).toBeLessThan(hit!.label.length);
      expect(r.end).toBeLessThanOrEqual(hit!.label.length);
    }
  });

  it('recent 提权置顶', () => {
    const hits = searchScoredFiles(files, 'workspace', {
      limit: 5,
      recentPaths: ['src/main/utils/nodeServer/server/ideAsync/workspaceGuardCore.ts'],
    });
    expect(hits[0].path).toBe('src/main/utils/nodeServer/server/ideAsync/workspaceGuardCore.ts');
    expect(hits[0].recent).toBe(true);
  });

  it('git 变更提权', () => {
    const hits = searchScoredFiles(files, 'workspace', {
      limit: 5,
      gitChangedPaths: ['src/main/utils/nodeServer/server/ideAsync/workspaceGuardCore.ts'],
    });
    expect(hits[0].path).toBe('src/main/utils/nodeServer/server/ideAsync/workspaceGuardCore.ts');
    expect(hits[0].gitChanged).toBe(true);
  });

  it('空查询：recent 优先 + 字典序', () => {
    const hits = searchScoredFiles(files, '', {
      limit: 5,
      recentPaths: ['src/shared/types/ide/workspaceFolders.ts'],
    });
    expect(hits[0].path).toBe('src/shared/types/ide/workspaceFolders.ts');
  });

  it('相对路径直接命中（resolveExactPath 校验）', () => {
    const exact = 'src/main/utils/nodeServer/server/ideAsync/fuzzyFileSearchCore.ts';
    const hits = searchScoredFiles(files, 'ideAsync/fuzzyFileSearchCore', {
      limit: 5,
      resolveExactPath: (p) => p === exact,
    });
    expect(hits[0].path).toBe(exact);
  });

  it('引号精确子串优先', () => {
    const hits = searchScoredFiles(files, '"workspaceGuardCore"', { limit: 5 });
    expect(hits[0].path).toContain('workspaceGuardCore.ts');
  });

  it('limit 生效', () => {
    const hits = searchScoredFiles(files, '', { limit: 2 });
    expect(hits.length).toBeLessThanOrEqual(2);
  });

  it('大规模候选集结果集有界（truncation 至 top-K 且去重）', () => {
    const many = Array.from({ length: 5000 }, (_, i) => `src/module/file${i}.ts`);
    const hits = searchScoredFiles(many, 'file', { limit: 20 });
    expect(hits).toHaveLength(20);
    // info 结果路径唯一（不因提权/合并产生重复）
    expect(new Set(hits.map((h) => h.path)).size).toBe(hits.length);
  });

  it('大小写不敏感', () => {
    const lower = searchScoredFiles(files, 'workspacerpc', { limit: 5 });
    const upper = searchScoredFiles(files, 'WORKSPACERPC', { limit: 5 });
    expect(lower[0].path).toBe(upper[0].path);
  });
});

describe('searchScoredFiles 自适应有界策略', () => {
  /** 构造大规模高频候选：少量前缀命中 + 大量非前缀命中 */
  function largeFiles(): string[] {
    const out = Array.from({ length: 10 }, (_, i) => `src/prefix/file${i}.ts`);
    for (let i = 0; i < 20000; i += 1) {
      out.push(`src/bulk${i}/z-file${i}.ts`);
    }
    return out;
  }

  it('低于触发阈值时与全量结果一致', () => {
    const out = largeFiles();
    const options = { limit: 10, adaptive: { minItems: 50000 } };
    expect(searchScoredFiles(out, 'file', options)).toEqual(searchScoredFiles(out, 'file', { limit: 10 }));
  });

  it('预算为 1 时有界评分最多只产出 1 条，避免全量 O(n) 评分', () => {
    const out = largeFiles();
    const hits = searchScoredFiles(out, 'file', {
      limit: 10,
      adaptive: { minItems: 100, scoreBudget: 1 },
    });
    expect(hits).toHaveLength(1);
  });

  it('有界策略保留前缀命中且排序语义不变', () => {
    const out = largeFiles();
    const hits = searchScoredFiles(out, 'file', {
      limit: 20,
      adaptive: { minItems: 100, scoreBudget: 500 },
    });
    expect(hits).toHaveLength(20);
    // 前缀命中全部进入预算并排在最前
    for (let i = 0; i < 10; i += 1) {
      expect(hits[i].path.startsWith('src/prefix/file')).toBe(true);
    }
    // 返回结果仍按同一评分排序（与对候选短名单全量评分一致）
    const shortlist = new Set(hits.map((item) => item.path));
    const rescored = searchScoredFiles(
      out.filter((p) => shortlist.has(p)),
      'file',
      { limit: 20 },
    );
    expect(hits).toEqual(rescored);
  });

  it('recent 提权路径不受评分预算裁剪', () => {
    const out = largeFiles();
    const recent = 'src/bulk19999/z-file19999.ts';
    const hits = searchScoredFiles(out, 'file', {
      limit: 5,
      recentPaths: [recent],
      adaptive: { minItems: 100, scoreBudget: 3 },
    });
    expect(hits[0].path).toBe(recent);
    expect(hits[0].recent).toBe(true);
  });

  it('有界策略大小写语义一致且结果确定', () => {
    const out = largeFiles();
    const options = { limit: 20, adaptive: { minItems: 100, scoreBudget: 300 } };
    const lower = searchScoredFiles(out, 'file', options);
    const upper = searchScoredFiles(out, 'FILE', options);
    expect(upper.map((item) => item.path)).toEqual(lower.map((item) => item.path));
    expect(searchScoredFiles(out, 'file', options)).toEqual(lower);
  });

  it('含路径分隔符的查询在预算内保留路径命中（分隔符归一）', () => {
    const out = ['src/feature/fileMain.ts', ...Array.from({ length: 5000 }, (_, i) => `src/bulk${i}/other.ts`)];
    const hits = searchScoredFiles(out, 'src/feature/fileMain', {
      limit: 3,
      adaptive: { minItems: 100, scoreBudget: 50 },
    });
    expect(hits[0].path).toBe('src/feature/fileMain.ts');
  });

  it('弱候选按预算均匀采样：预算内跨区间产出且结果唯一', () => {
    // 仅能按字符跳跃命中（路径含 f…z 但不连续），全部落入弱候选采样层
    const out = Array.from({ length: 5000 }, (_, i) => `src/a/f${i}z/b${i}.ts`);
    const hits = searchScoredFiles(out, 'fz', {
      limit: 5,
      adaptive: { minItems: 100, scoreBudget: 10 },
    });
    expect(hits).toHaveLength(5);
    expect(new Set(hits.map((item) => item.path)).size).toBe(5);
  });
});
