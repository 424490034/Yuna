/**
 * workspaceSearchIndexCore 测试：前缀/倒排候选收窄、大小写、增量失效、降级回退、
 * 与全量扫描的排序/截断语义一致性，以及适配层候选顺序保持。
 */
import {
  prepareQuery,
  searchScoredFiles,
  type ScoredFileItem,
  type SearchScoredOptions,
} from '../fuzzyFileSearchCore';
import { createWorkspaceSearchIndex } from '../workspaceSearchIndexCore';
import {
  invalidateWorkspaceFileSearchIndex,
  narrowWorkspaceFileSearchCandidates,
} from '../workspaceIndexAdapter';

/** 用核心索引收窄后按清单顺序回填候选池（等价适配层行为） */
function pooledSearch(files: string[], query: string, options: SearchScoredOptions): ScoredFileItem[] {
  const index = createWorkspaceSearchIndex();
  index.sync(files);
  const candidates = index.narrow(prepareQuery(query));
  if (candidates === null) {
    return searchScoredFiles(files, query, options);
  }
  const candidateSet = new Set(candidates);
  const pool = files.filter((file) => candidateSet.has(file));
  return searchScoredFiles(pool, query, options);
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
    const candidates = index.narrow(prepareQuery('worksp'));
    expect(candidates).not.toBeNull();
    const set = new Set(candidates ?? []);
    expect(set.has('src/a/workspaceFile.ts')).toBe(true);
    expect(set.has('src/b/workspaceIndex.ts')).toBe(true);
    expect(set.has('src/a/other.ts')).toBe(false);
    expect(set.has('README.md')).toBe(false);
  });

  it('候选集为真实命中的超集（不丢失命中）', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    const candidates = index.narrow(prepareQuery('worksp'));
    const set = new Set(candidates ?? []);
    const hits = searchScoredFiles(SAMPLE_FILES, 'worksp', { limit: 10 });
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) {
      expect(set.has(hit.path)).toBe(true);
    }
  });

  it('大小写不敏感：大写查询候选与小写一致', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    const lower = new Set(index.narrow(prepareQuery('workspace')) ?? []);
    const upper = new Set(index.narrow(prepareQuery('WORKSPACE')) ?? []);
    expect([...upper].sort()).toEqual([...lower].sort());
  });

  it('缺失字符桶直接判定无候选', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    expect(index.narrow(prepareQuery('zzzz'))).toEqual([]);
  });
});

describe('增量维护与失效回退', () => {
  it('新增/删除文件后索引增量同步', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    expect([...(index.narrow(prepareQuery('workspacenew')) ?? [])]).not.toContain('src/c/workspaceNew.ts');

    const added = [...SAMPLE_FILES, 'src/c/workspaceNew.ts'];
    index.sync(added);
    expect([...(index.narrow(prepareQuery('workspacenew')) ?? [])]).toContain('src/c/workspaceNew.ts');

    index.sync(SAMPLE_FILES);
    expect([...(index.narrow(prepareQuery('workspacenew')) ?? [])]).not.toContain('src/c/workspaceNew.ts');
    expect(index.size()).toBe(SAMPLE_FILES.length);
  });

  it('超上限降级返回 null，文件数回落后恢复', () => {
    const index = createWorkspaceSearchIndex({ maxFiles: 2 });
    index.sync(['a.ts', 'b.ts', 'c.ts']);
    expect(index.degraded()).toBe(true);
    expect(index.narrow(prepareQuery('a'))).toBeNull();

    index.sync(['a.ts', 'b.ts']);
    expect(index.degraded()).toBe(false);
    expect(index.narrow(prepareQuery('a'))).not.toBeNull();
  });

  it('空查询/无可索引字符回退全量扫描（null）', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    expect(index.narrow(prepareQuery(''))).toBeNull();
    expect(index.narrow(prepareQuery('中文'))).toBeNull();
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
  const root = 'C:/__p9f58__/search-root';

  afterEach(() => {
    invalidateWorkspaceFileSearchIndex(root);
  });

  it('返回候选并保持清单原顺序，失效后可见新文件', () => {
    const files = ['src/a/workspaceFile.ts', 'src/a/other.ts'];
    const first = narrowWorkspaceFileSearchCandidates(root, files, prepareQuery('worksp'));
    expect(first).toEqual(['src/a/workspaceFile.ts']);

    invalidateWorkspaceFileSearchIndex(root);
    const updated = [...files, 'src/b/workspaceExtra.ts'];
    const second = narrowWorkspaceFileSearchCandidates(root, updated, prepareQuery('worksp'));
    expect(second).toEqual(['src/a/workspaceFile.ts', 'src/b/workspaceExtra.ts']);
  });

  it('无法收窄时返回 null（回退全量）', () => {
    expect(narrowWorkspaceFileSearchCandidates(root, ['a.ts'], prepareQuery(''))).toBeNull();
  });
});
