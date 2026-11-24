/**
 * workspaceSearchIndexCore 测试：前缀/倒排候选收窄、大小写、增量失效、降级回退、
 * 高频字符与候选过大自适应、增量维护阈值配置，以及与全量扫描的排序/截断语义一致。
 */
import {
  prepareQuery,
  searchScoredFiles,
  type ScoredFileItem,
  type SearchScoredOptions,
} from '../fuzzyFileSearchCore';
import { createWorkspaceSearchIndex, type WorkspaceSearchIndex } from '../workspaceSearchIndexCore';
import {
  invalidateWorkspaceFileSearchIndex,
  narrowWorkspaceFileSearchCandidates,
} from '../workspaceIndexAdapter';

/** 按索引收窄结果回填候选池（等价适配层行为），不可收窄时回退全量 */
function pooledSearch(files: string[], query: string, options: SearchScoredOptions): ScoredFileItem[] {
  const index = createWorkspaceSearchIndex();
  index.sync(files);
  const result = index.narrow(prepareQuery(query));
  if (!result.paths) {
    return searchScoredFiles(files, query, options);
  }
  const candidateSet = new Set(result.paths);
  const pool = files.filter((file) => candidateSet.has(file));
  return searchScoredFiles(pool, query, options);
}

/** 取候选路径数组（null 回退时返回 null，便于断言） */
function narrowPaths(index: WorkspaceSearchIndex, query: string): string[] | null {
  return index.narrow(prepareQuery(query)).paths;
}

const SAMPLE_FILES = [
  'src/a/workspaceFile.ts',
  'src/a/other.ts',
  'src/b/workspaceIndex.ts',
  'README.md',
  'src/a/fileSystemUtilCore.ts',
];

describe('倒排候选收窄', () => {
  it('前缀命中：收窄到包含查询全部字符的文件', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    const set = new Set(narrowPaths(index, 'worksp') ?? []);
    expect(set.has('src/a/workspaceFile.ts')).toBe(true);
    expect(set.has('src/b/workspaceIndex.ts')).toBe(true);
    expect(set.has('src/a/other.ts')).toBe(false);
    expect(set.has('README.md')).toBe(false);
  });

  it('候选集为真实命中的超集（不丢失命中）', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    const set = new Set(narrowPaths(index, 'worksp') ?? []);
    const hits = searchScoredFiles(SAMPLE_FILES, 'worksp', { limit: 10 });
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) {
      expect(set.has(hit.path)).toBe(true);
    }
  });

  it('大小写不敏感：大写查询候选与小写一致', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    const lower = new Set(narrowPaths(index, 'workspace') ?? []);
    const upper = new Set(narrowPaths(index, 'WORKSPACE') ?? []);
    expect([...upper].sort()).toEqual([...lower].sort());
  });

  it('缺失字符桶直接判定无候选', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    expect(narrowPaths(index, 'zzzz')).toEqual([]);
  });
});

describe('增量维护与失效回退', () => {
  it('新增/删除文件后索引增量同步', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    expect(narrowPaths(index, 'workspacenew') ?? []).not.toContain('src/c/workspaceNew.ts');

    const added = [...SAMPLE_FILES, 'src/c/workspaceNew.ts'];
    index.sync(added);
    expect(narrowPaths(index, 'workspacenew') ?? []).toContain('src/c/workspaceNew.ts');

    index.sync(SAMPLE_FILES);
    expect(narrowPaths(index, 'workspacenew') ?? []).not.toContain('src/c/workspaceNew.ts');
    expect(index.size()).toBe(SAMPLE_FILES.length);
  });

  it('同一清单再次同步不做重复写入', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    index.sync([...SAMPLE_FILES]);
    expect(index.size()).toBe(SAMPLE_FILES.length);
    expect(narrowPaths(index, 'worksp')).not.toBeNull();
  });

  it('超上限降级返回 null，文件数回落后恢复', () => {
    const index = createWorkspaceSearchIndex({ maxFiles: 2 });
    index.sync(['a.ts', 'b.ts', 'c.ts']);
    const degraded = index.narrow(prepareQuery('a'));
    expect(index.degraded()).toBe(true);
    expect(degraded.paths).toBeNull();
    expect(degraded.oversized).toBe(false);
    expect(degraded.reason).toBe('degraded');

    index.sync(['a.ts', 'b.ts']);
    expect(index.degraded()).toBe(false);
    expect(narrowPaths(index, 'a')).not.toBeNull();
  });

  it('空查询/无可索引字符回退全量扫描（null）', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    expect(narrowPaths(index, '')).toBeNull();
    expect(narrowPaths(index, '中文')).toBeNull();
  });

  it('大改动触发重建后仍保持索引正确（阈值可配置）', () => {
    const index = createWorkspaceSearchIndex({ maxFiles: 200, rebuildChurnRatio: 0.01 });
    const files = Array.from({ length: 100 }, (_, i) => `src/keep/file${i}workspace.ts`);
    index.sync(files);
    // 整体替换为新清单，改动占比超过重建阈值
    const replaced = Array.from({ length: 100 }, (_, i) => `src/next/other${i}workspace.ts`);
    index.sync(replaced);
    expect(index.size()).toBe(100);
    expect(narrowPaths(index, 'other42workspace') ?? []).toContain('src/next/other42workspace.ts');
    const keepCandidates = narrowPaths(index, 'keep42workspace') ?? [];
    expect(keepCandidates.every((p) => p.startsWith('src/next/'))).toBe(true);
  });

  it('空洞阈值可配置：频繁删减后仍可继续新增且不误降级', () => {
    const index = createWorkspaceSearchIndex({
      maxFiles: 64,
      compactHoleThreshold: 2,
      compactRatio: 0.1,
    });
    const base = Array.from({ length: 40 }, (_, i) => `src/base/base${i}.ts`);
    index.sync(base);
    const letters = ['a', 'b', 'c', 'd', 'e', 'f'];
    for (let round = 0; round < 6; round += 1) {
      index.sync([]);
      const next = Array.from({ length: 40 }, (_, i) => `src/dir${letters[round]}/token${i}${letters[round]}.ts`);
      index.sync(next);
      const candidates = narrowPaths(index, `token${round}${letters[round]}`) ?? [];
      expect(candidates).toContain(`src/dir${letters[round]}/token${round}${letters[round]}.ts`);
      // 其他轮次文件不含本轮专属字母，不应出现在候选
      expect(candidates.some((p) => p.includes(`/dir${letters[(round + 1) % 6]}/`))).toBe(false);
    }
    expect(index.size()).toBe(40);
    expect(index.degraded()).toBe(false);
  });
});

describe('高频字符与候选过大自适应', () => {
  it('高频字符无法收窄：返回 null 并标记 oversized', () => {
    const index = createWorkspaceSearchIndex({ oversizedMinFiles: 10 });
    const files = Array.from({ length: 200 }, (_, i) => `src/mod${i}/index.ts`);
    index.sync(files);
    const result = index.narrow(prepareQuery('is'));
    expect(result.paths).toBeNull();
    expect(result.oversized).toBe(true);
    expect(result.reason).toBe('high-frequency');
  });

  it('小目录高频字符不触发有界策略（回退全量评分）', () => {
    const index = createWorkspaceSearchIndex({ oversizedMinFiles: 1000 });
    const files = Array.from({ length: 20 }, (_, i) => `src/mod${i}/index.ts`);
    index.sync(files);
    const result = index.narrow(prepareQuery('is'));
    expect(result.paths).toBeNull();
    expect(result.oversized).toBe(false);
  });

  it('候选占比超过阈值：放弃候选集并标记 oversized', () => {
    const index = createWorkspaceSearchIndex({
      oversizedMinFiles: 10,
      oversizedRatio: 0.8,
      highFrequencyRatio: 0.99,
    });
    // 100 个文件里 90 个含 'x'，字符不属高频但候选占比过高
    const files = Array.from({ length: 100 }, (_, i) => `src/item${i}${i < 90 ? 'x' : ''}.ts`);
    index.sync(files);
    const result = index.narrow(prepareQuery('x'));
    expect(result.paths).toBeNull();
    expect(result.oversized).toBe(true);
    expect(result.reason).toBe('oversized');
    expect(result.candidateCount).toBe(90);
  });

  it('候选占比低于阈值：正常返回候选', () => {
    const index = createWorkspaceSearchIndex({
      oversizedMinFiles: 10,
      oversizedRatio: 0.8,
      highFrequencyRatio: 0.99,
    });
    const files = Array.from({ length: 100 }, (_, i) => `src/item${i}${i < 30 ? 'yx' : ''}.ts`);
    index.sync(files);
    const result = index.narrow(prepareQuery('yx'));
    expect(result.paths).not.toBeNull();
    expect(result.oversized).toBe(false);
    expect(result.reason).toBe('index');
    expect(result.candidateCount).toBe(30);
  });
});

describe('与全量扫描语义一致（排序/截断）', () => {
  const files: string[] = [];
  for (let i = 0; i < 2000; i += 1) {
    files.push(`src/module/file${i}.ts`);
  }
  files.push('src/mixed/File10.ts', 'src/mixed/file10.ts', 'src/mixed/f1Xle.ts');

  const queries = ['file', 'file1', 'f1', 'src/module/file12', '"file12"', 'module file2'];

  it.each(queries)('查询 %s 的候选结果与全量一致且截断稳定', (query) => {
    const pooled = pooledSearch(files, query, { limit: 20 });
    const full = searchScoredFiles(files, query, { limit: 20 });
    expect(pooled).toEqual(full);
    expect(new Set(pooled.map((item) => item.path)).size).toBe(pooled.length);
  });

  it('含路径分隔符的查询与全量一致（含根级文件）', () => {
    const rootFiles = ['bar', 'src/foo/bar.ts', 'src/foo/baz.ts'];
    const options: SearchScoredOptions = { limit: 10 };
    expect(pooledSearch(rootFiles, '/bar', options)).toEqual(searchScoredFiles(rootFiles, '/bar', options));
  });

  it('recent/git 提权在收窄后语义不变', () => {
    const options: SearchScoredOptions = {
      limit: 20,
      recentPaths: ['src/module/file12.ts'],
      gitChangedPaths: ['src/module/file20.ts'],
    };
    const pooled = pooledSearch(files, 'file', options);
    const full = searchScoredFiles(files, 'file', options);
    expect(pooled).toEqual(full);
  });
});

describe('适配层候选收窄与缓存', () => {
  const root = 'C:/__p9g65__/search-root';

  afterEach(() => {
    invalidateWorkspaceFileSearchIndex(root);
    delete process.env.YUNA_SEARCH_INDEX_OVERSIZED_MIN_FILES;
    delete process.env.YUNA_SEARCH_INDEX_OVERSIZED_RATIO;
  });

  it('返回候选并保持清单原顺序，失效后可见新文件', () => {
    const files = ['src/a/workspaceFile.ts', 'src/a/other.ts'];
    const first = narrowWorkspaceFileSearchCandidates(root, files, prepareQuery('worksp'));
    expect(first.candidates).toEqual(['src/a/workspaceFile.ts']);
    expect(first.totalCount).toBe(files.length);
    expect(first.oversized).toBe(false);

    invalidateWorkspaceFileSearchIndex(root);
    const updated = [...files, 'src/b/workspaceExtra.ts'];
    const second = narrowWorkspaceFileSearchCandidates(root, updated, prepareQuery('worksp'));
    expect(second.candidates).toEqual(['src/a/workspaceFile.ts', 'src/b/workspaceExtra.ts']);
  });

  it('无法收窄时返回 null 候选（回退全量）', () => {
    const result = narrowWorkspaceFileSearchCandidates(root, ['a.ts'], prepareQuery(''));
    expect(result.candidates).toBeNull();
    expect(result.oversized).toBe(false);
    expect(result.candidateCount).toBe(0);
  });

  it('阈值可由环境变量配置：小目录也可标记 oversized', () => {
    process.env.YUNA_SEARCH_INDEX_OVERSIZED_MIN_FILES = '2';
    process.env.YUNA_SEARCH_INDEX_OVERSIZED_RATIO = '0.5';
    const files = ['src/a/index.ts', 'src/b/index.ts', 'src/c/index.ts'];
    const result = narrowWorkspaceFileSearchCandidates(root, files, prepareQuery('is'));
    expect(result.candidates).toBeNull();
    expect(result.oversized).toBe(true);
    expect(result.totalCount).toBe(3);
  });
});
