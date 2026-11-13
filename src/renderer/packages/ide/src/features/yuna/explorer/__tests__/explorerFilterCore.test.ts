/**
 * explorerFilterCore 单测 — 树过滤纯函数：
 * 过滤模式（保留自身/后代命中）+ 高亮模式（全树保留 + 命中区间）+ 目录角标计数 + 上限截断。
 */

import { createExplorerModel, type ExplorerModel } from '../explorerModel';
import { flattenRows, type ExplorerRow } from '../flattenRows';
import type { DirListData } from '../types';
import {
  FILTER_RESULT_LIMIT,
  countMatchesInChildren,
  filterTreeRows,
  fuzzyMatchRanges,
  isRowMatched,
  matchRangesInSegment,
} from '../explorerFilterCore';

/** expanded 键格式（与 flattenRows 约定一致：rootKey:rel） */
function expKey(rootKey: string, rel: string): string {
  return `${rootKey}:${rel}`;
}

/** 构造 DirListData 的便捷工厂 */
function dirData(entries: { name: string; isDirectory: boolean; rel: string }[], truncated = false): DirListData {
  return { entries, truncated, total: entries.length };
}

/** 构建基础模型：根 [src(dir), alpha.ts, beta.txt, readme.md]；src [gamma.ts] */
function createBasicModel(): ExplorerModel {
  const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
  model.loadDir('rk', '', dirData([
    { name: 'src', isDirectory: true, rel: 'src' },
    { name: 'alpha.ts', isDirectory: false, rel: 'alpha.ts' },
    { name: 'beta.txt', isDirectory: false, rel: 'beta.txt' },
    { name: 'readme.md', isDirectory: false, rel: 'readme.md' },
  ]));
  model.loadDir('rk', 'src', dirData([{ name: 'gamma.ts', isDirectory: false, rel: 'src/gamma.ts' }]));
  return model;
}

/** 构建压缩链模型：根 > a > b > c（链压缩单行）> c 内 [f1.ts, other.md] */
function createChainModel(): ExplorerModel {
  const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
  model.loadDir('rk', '', dirData([{ name: 'a', isDirectory: true, rel: 'a' }]));
  model.loadDir('rk', 'a', dirData([{ name: 'b', isDirectory: true, rel: 'a/b' }]));
  model.loadDir('rk', 'a/b', dirData([{ name: 'c', isDirectory: true, rel: 'a/b/c' }]));
  model.loadDir('rk', 'a/b/c', dirData([
    { name: 'f1.ts', isDirectory: false, rel: 'a/b/c/f1.ts' },
    { name: 'other.md', isDirectory: false, rel: 'a/b/c/other.md' },
  ]));
  return model;
}

/** 生成可见行的便捷入口（根默认展开可选） */
function rowsOf(model: ExplorerModel, expandedRels: string[] = ['']): ExplorerRow[] {
  return flattenRows(model, { expanded: new Set(expandedRels.map((rel) => expKey('rk', rel))), order: 'default' });
}

describe('matchRangesInSegment 单段命中区间', () => {
  it('空名称或空查询返回空区间', () => {
    expect(matchRangesInSegment('', 'a')).toEqual([]);
    expect(matchRangesInSegment('a.ts', '')).toEqual([]);
  });

  it('单次命中返回正确区间', () => {
    expect(matchRangesInSegment('beta.txt', 'eta')).toEqual([{ start: 1, end: 4 }]);
  });

  it('大小写不敏感（区间落在原名称坐标）', () => {
    expect(matchRangesInSegment('ReadMe.md', 'adme')).toEqual([{ start: 2, end: 6 }]);
  });

  it('多次命中返回全部不重叠区间', () => {
    expect(matchRangesInSegment('banana', 'an')).toEqual([
      { start: 1, end: 3 },
      { start: 3, end: 5 },
    ]);
  });

  it('查询长于名称不命中', () => {
    expect(matchRangesInSegment('ab', 'abc')).toEqual([]);
  });
});

describe('isRowMatched 行级命中', () => {
  it('截断标记行永不命中', () => {
    const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
    model.loadDir('rk', '', dirData([{ name: 'sub', isDirectory: true, rel: 'sub' }], true));
    const rows = rowsOf(model, ['', 'sub']);
    const marker = rows.find((r) => r.isTruncationMarker);
    expect(marker).toBeTruthy();
    expect(isRowMatched(marker as ExplorerRow, 'proj')).toBe(false);
  });

  it('压缩行任一段命中即命中', () => {
    const model = createChainModel();
    const rows = rowsOf(model);
    const chainRow = rows.find((r) => r.key === expKey('rk', 'a/b/c')) as ExplorerRow;
    expect(isRowMatched(chainRow, 'b')).toBe(true);
    expect(isRowMatched(chainRow, 'zzz')).toBe(false);
  });
});

describe('filterTreeRows 空查询', () => {
  it('空查询原样返回（rows 同引用、映射为空、不截断）', () => {
    const model = createBasicModel();
    const rows = rowsOf(model);
    const result = filterTreeRows(rows, '', { mode: 'filter' });
    expect(result.rows).toBe(rows);
    expect(result.highlightByKey.size).toBe(0);
    expect(result.countByKey.size).toBe(0);
    expect(result.truncated).toBe(false);
  });

  it('空白查询视为未过滤', () => {
    const model = createBasicModel();
    const rows = rowsOf(model);
    expect(filterTreeRows(rows, '   ', { mode: 'filter' }).rows).toBe(rows);
  });
});

describe('filterTreeRows 过滤模式', () => {
  it('保留命中文件行并输出命中区间，剔除未命中文件', () => {
    const model = createBasicModel();
    const rows = rowsOf(model);
    const result = filterTreeRows(rows, 'alpha', { mode: 'filter' });
    const keys = result.rows.map((r) => r.key);
    expect(keys).toContain(expKey('rk', 'alpha.ts'));
    expect(keys).not.toContain(expKey('rk', 'beta.txt'));
    expect(result.highlightByKey.get(expKey('rk', 'alpha.ts'))).toEqual([{ start: 0, end: 5 }]);
  });

  it('大小写不敏感：大写查询命中小写文件（区间在原名坐标）', () => {
    const model = createBasicModel();
    const rows = rowsOf(model);
    const result = filterTreeRows(rows, 'ALPHA', { mode: 'filter' });
    expect(result.highlightByKey.get(expKey('rk', 'alpha.ts'))).toEqual([{ start: 0, end: 5 }]);
  });

  it('目录后代命中：祖先目录与根保留，无命中兄弟目录剔除', () => {
    const model = createBasicModel();
    const rows = rowsOf(model, ['', 'src']);
    const result = filterTreeRows(rows, 'gamma', { mode: 'filter' });
    const keys = result.rows.map((r) => r.key);
    // 祖先链保留
    expect(keys).toContain(expKey('rk', ''));
    expect(keys).toContain(expKey('rk', 'src'));
    expect(keys).toContain(expKey('rk', 'src/gamma.ts'));
    // 未命中文件剔除
    expect(keys).not.toContain(expKey('rk', 'alpha.ts'));
  });

  it('目录自身命中即保留（即使无可见后代命中）', () => {
    const model = createBasicModel();
    const rows = rowsOf(model);
    const result = filterTreeRows(rows, 'src', { mode: 'filter' });
    const keys = result.rows.map((r) => r.key);
    expect(keys).toContain(expKey('rk', 'src'));
    expect(keys).not.toContain(expKey('rk', 'alpha.ts'));
  });

  it('目录角标计数：仅统计后代命中行数', () => {
    const model = createBasicModel();
    model.loadDir('rk', '', dirData([
      { name: 'src', isDirectory: true, rel: 'src' },
      { name: 'alpha.ts', isDirectory: false, rel: 'alpha.ts' },
    ]));
    const rows = rowsOf(model, ['', 'src']);
    const result = filterTreeRows(rows, 'a', { mode: 'filter' });
    // src 下 gamma.ts 与根下 alpha.ts 均含 'a'
    expect(result.countByKey.get(expKey('rk', ''))).toBe(2);
    expect(result.countByKey.get(expKey('rk', 'src'))).toBe(1);
    // 文件行无角标计数
    expect(result.countByKey.has(expKey('rk', 'src/gamma.ts'))).toBe(false);
  });

  it('截断标记行跟随其目录行去留', () => {
    const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
    model.loadDir('rk', '', dirData([
      { name: 'hit.ts', isDirectory: false, rel: 'hit.ts' },
      { name: 'miss.ts', isDirectory: false, rel: 'miss.ts' },
    ], true));
    const rows = rowsOf(model);
    const markerKey = `${expKey('rk', '')}:truncated`;
    // 目录（根）保留 → 标记行保留
    expect(filterTreeRows(rows, 'hit', { mode: 'filter' }).rows.map((r) => r.key)).toContain(markerKey);
    // 目录（根）自身不命中且无后代命中（query 无任何命中）→ 标记行剔除
    expect(filterTreeRows(rows, 'zzz', { mode: 'filter' }).rows.map((r) => r.key)).not.toContain(markerKey);
  });
});

describe('filterTreeRows 压缩行兼容', () => {
  it('链前段命中：整行保留且区间落在组合显示名坐标', () => {
    const model = createChainModel();
    const rows = rowsOf(model);
    const chainKey = expKey('rk', 'a/b/c');
    const result = filterTreeRows(rows, 'b', { mode: 'filter' });
    expect(result.rows.map((r) => r.key)).toContain(chainKey);
    // 组合显示名 'a/b/c' 中 'b' 位于 [2,3)
    expect(result.highlightByKey.get(chainKey)).toEqual([{ start: 2, end: 3 }]);
  });

  it('链尾段命中：整行保留且区间正确', () => {
    const model = createChainModel();
    const rows = rowsOf(model);
    const chainKey = expKey('rk', 'a/b/c');
    const result = filterTreeRows(rows, 'c', { mode: 'filter' });
    expect(result.rows.map((r) => r.key)).toContain(chainKey);
    expect(result.highlightByKey.get(chainKey)).toEqual([{ start: 4, end: 5 }]);
  });

  it('压缩行整链无命中但链尾后代命中：行保留', () => {
    const model = createChainModel();
    const rows = rowsOf(model, ['', 'a/b/c']);
    const result = filterTreeRows(rows, 'f1', { mode: 'filter' });
    const keys = result.rows.map((r) => r.key);
    expect(keys).toContain(expKey('rk', ''));
    expect(keys).toContain(expKey('rk', 'a/b/c'));
    expect(keys).toContain(expKey('rk', 'a/b/c/f1.ts'));
    expect(keys).not.toContain(expKey('rk', 'a/b/c/other.md'));
  });
});

describe('filterTreeRows 高亮模式', () => {
  it('全树保留 + 命中区间照常输出', () => {
    const model = createBasicModel();
    const rows = rowsOf(model);
    const result = filterTreeRows(rows, 'alpha', { mode: 'highlight' });
    const keys = result.rows.map((r) => r.key);
    // 未命中行也保留
    expect(keys).toContain(expKey('rk', 'beta.txt'));
    expect(keys).toContain(expKey('rk', 'readme.md'));
    // 命中区间仍输出
    expect(result.highlightByKey.get(expKey('rk', 'alpha.ts'))).toEqual([{ start: 0, end: 5 }]);
    expect(result.truncated).toBe(false);
  });

  it('高亮模式下目录角标计数照常输出', () => {
    const model = createBasicModel();
    const rows = rowsOf(model, ['', 'src']);
    const result = filterTreeRows(rows, 'gamma', { mode: 'highlight' });
    expect(result.countByKey.get(expKey('rk', ''))).toBe(1);
    expect(result.countByKey.get(expKey('rk', 'src'))).toBe(1);
  });
});

describe('filterTreeRows 上限保护', () => {
  it('上限常量为 512', () => {
    expect(FILTER_RESULT_LIMIT).toBe(512);
  });

  it('命中行超上限：截断至 512 并标记 truncated', () => {
    const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
    const entries = Array.from({ length: FILTER_RESULT_LIMIT + 50 }, (_, i) => ({
      name: `f${i}.ts`,
      isDirectory: false,
      rel: `f${i}.ts`,
    }));
    model.loadDir('rk', '', dirData(entries));
    const rows = rowsOf(model);
    const result = filterTreeRows(rows, 'f', { mode: 'filter' });
    expect(result.rows).toHaveLength(FILTER_RESULT_LIMIT);
    expect(result.truncated).toBe(true);
  });

  it('命中行未超上限：不截断', () => {
    const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
    const entries = Array.from({ length: 10 }, (_, i) => ({
      name: `f${i}.ts`,
      isDirectory: false,
      rel: `f${i}.ts`,
    }));
    model.loadDir('rk', '', dirData(entries));
    const rows = rowsOf(model);
    const result = filterTreeRows(rows, 'f', { mode: 'filter' });
    expect(result.rows).toHaveLength(11);
    expect(result.truncated).toBe(false);
  });
});

describe('filterTreeRows 过滤模式平铺', () => {
  it('配合 bypassNesting 构建的行在过滤后仍为平铺（无嵌套行）', () => {
    const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
    model.loadDir('rk', '', dirData([
      { name: 'a.ts', isDirectory: false, rel: 'a.ts' },
      { name: 'a.js', isDirectory: false, rel: 'a.js' },
      { name: 'b.ts', isDirectory: false, rel: 'b.ts' },
    ]));
    const rows = flattenRows(model, {
      expanded: new Set([expKey('rk', '')]),
      order: 'default',
      fileNesting: { enabled: true, expand: true, patterns: { '*.ts': '${capture}.js' } },
      bypassNesting: true,
    });
    // 平铺行：所有文件同层且无嵌套计数
    expect(rows.every((r) => r.nestedCount === 0)).toBe(true);
    expect(rows.slice(1).every((r) => r.depth === 1)).toBe(true);
    const result = filterTreeRows(rows, 'a', { mode: 'filter' });
    expect(result.rows.map((r) => r.node.name)).toEqual(['proj', 'a.js', 'a.ts']);
  });
});

describe('countMatchesInChildren 独立计数', () => {
  it('统计目录后代命中行数（跨压缩行）', () => {
    const model = createChainModel();
    const rows = rowsOf(model, ['', 'a/b/c']);
    const isMatch = (r: ExplorerRow) => isRowMatched(r, 'f1');
    expect(countMatchesInChildren(rows, expKey('rk', ''), isMatch)).toBe(1);
    expect(countMatchesInChildren(rows, expKey('rk', 'a/b/c'), isMatch)).toBe(1);
  });

  it('目录 key 不存在返回 0', () => {
    const model = createBasicModel();
    const rows = rowsOf(model);
		expect(countMatchesInChildren(rows, 'rk:not-exist', () => true)).toBe(0);
	});
});

describe('模糊匹配 fuzzyMatchRanges', () => {
	it('按序命中并合并连续段', () => {
		expect(fuzzyMatchRanges('fooBar.ts', 'fbt')).toEqual([
			{ start: 0, end: 1 },
			{ start: 3, end: 4 },
			{ start: 7, end: 8 },
		]);
	});

	it('连续命中合并为一段', () => {
		expect(fuzzyMatchRanges('foobar.ts', 'foo')).toEqual([{ start: 0, end: 3 }]);
	});

	it('乱序或缺失字符不命中', () => {
		expect(fuzzyMatchRanges('foobar.ts', 'of')).toEqual([]);
		expect(fuzzyMatchRanges('foo', 'fox')).toEqual([]);
	});

	it('大小写与空白不敏感', () => {
		expect(fuzzyMatchRanges('FooBar', 'f o b')).toEqual([
			{ start: 0, end: 2 },
			{ start: 3, end: 4 },
		]);
	});
});
