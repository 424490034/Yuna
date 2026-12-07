/**
 * commitDiffStatCore 测试 — diff 文件切分、增删统计与 scope 候选推断
 */
import {
  buildDiffStat,
  collectScopeCandidates,
  formatDiffStat,
  splitDiffFileSegments,
} from '../commitDiffStatCore';

/** 构造最小统一 diff 片段 */
function fileDiff(path: string, body: string): string {
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${body}`;
}

describe('splitDiffFileSegments', () => {
  it('按 diff --git 切分并提取 +++ 路径', () => {
    const diff = [fileDiff('src/a.ts', '+a'), fileDiff('src/b.ts', '-b')].join('\n');
    expect(splitDiffFileSegments(diff).map((segment) => segment.path)).toEqual([
      'src/a.ts',
      'src/b.ts',
    ]);
  });

  it('无文件头时整体作为一段（路径为空）', () => {
    expect(splitDiffFileSegments('plain body').map((segment) => segment.path)).toEqual(['']);
  });

  it('空白 diff 返回空数组', () => {
    expect(splitDiffFileSegments('   ')).toEqual([]);
  });
});

describe('buildDiffStat', () => {
  it('统计增删行并忽略文件头 +++/---', () => {
    const diff = fileDiff('src/a.ts', '+one\n+two\n-old');
    expect(buildDiffStat(diff)).toEqual([{ path: 'src/a.ts', added: 2, removed: 1 }]);
  });

  it('无文件路径时返回空统计', () => {
    expect(buildDiffStat('plain body')).toEqual([]);
  });
});

describe('formatDiffStat', () => {
  it('空统计给出占位说明', () => {
    expect(formatDiffStat([])).toContain('no file stat');
  });

  it('格式化为 +N/-M 行', () => {
    expect(formatDiffStat([{ path: 'src/a.ts', added: 1, removed: 2 }])).toBe(
      '- src/a.ts (+1/-2)',
    );
  });
});

describe('collectScopeCandidates', () => {
  it('取文件名上一级目录并按频次排序', () => {
    const candidates = collectScopeCandidates([
      'src/main/utils/git/a.ts',
      'src/main/utils/git/b.ts',
      'src/renderer/scm/c.ts',
    ]);
    expect(candidates[0]).toBe('git');
    expect(candidates).toContain('scm');
  });

  it('过滤过宽目录与顶层文件', () => {
    expect(collectScopeCandidates(['src/index.ts', 'package.json'])).toEqual([]);
  });
});
