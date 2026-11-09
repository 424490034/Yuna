/**
 * reviewDiffCore 单测 — diff 解析、排除、统计与代理数量
 */

import {
  chunkReviewFiles,
  getRecommendedReviewAgentCount,
  getReviewDiffPreview,
  isSensitiveReviewPath,
  normalizeReviewPath,
  parseUnifiedDiff,
  reviewExclusionReason,
  shouldInlineReviewDiff,
} from '../reviewDiffCore';

/** 构造两文件 diff 样例 */
const SAMPLE_DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  'index 111..222 100644',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1,2 +1,3 @@',
  ' keep',
  '-old',
  '+new',
  '+added',
  'diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml',
  'index 333..444 100644',
  '--- a/pnpm-lock.yaml',
  '+++ b/pnpm-lock.yaml',
  '@@ -1,1 +1,1 @@',
  '-a',
  '+b',
].join('\n');

describe('parseUnifiedDiff', () => {
  it('解析参与审查文件与增删行', () => {
    const snapshot = parseUnifiedDiff(SAMPLE_DIFF);
    expect(snapshot.files).toHaveLength(1);
    expect(snapshot.files[0].path).toBe('src/a.ts');
    expect(snapshot.files[0].linesAdded).toBe(2);
    expect(snapshot.files[0].linesRemoved).toBe(1);
    expect(snapshot.totalAdded).toBe(2);
    expect(snapshot.totalRemoved).toBe(1);
    expect(snapshot.excluded).toEqual([
      { path: 'pnpm-lock.yaml', reason: '锁文件', linesAdded: 1, linesRemoved: 1 },
    ]);
  });

  it('空 diff 返回空快照', () => {
    expect(parseUnifiedDiff('')).toEqual({
      files: [],
      excluded: [],
      totalAdded: 0,
      totalRemoved: 0,
      rawDiff: '',
    });
  });

  it('新文件（--- /dev/null）可回填路径', () => {
    const snapshot = parseUnifiedDiff(
      ['diff --git a/new.ts b/new.ts', '--- /dev/null', '+++ b/new.ts', '@@ -0,0 +1,1 @@', '+hello'].join('\n'),
    );
    expect(snapshot.files[0].path).toBe('new.ts');
    expect(snapshot.files[0].linesAdded).toBe(1);
  });

  it('hunk 内以 ++/-- 开头的变更内容不被误判为文件头', () => {
    const snapshot = parseUnifiedDiff(
      [
        'diff --git a/a.ts b/a.ts',
        '--- a/a.ts',
        '+++ b/a.ts',
        '@@ -1 +1,2 @@',
        '+++heading',
        '---separator',
      ].join('\n'),
    );
    expect(snapshot.files[0].linesAdded).toBe(1);
    expect(snapshot.files[0].linesRemoved).toBe(1);
  });
});

describe('reviewExclusionReason', () => {
  it('识别常见排除路径', () => {
    expect(reviewExclusionReason('pnpm-lock.yaml')).toBe('锁文件');
    expect(reviewExclusionReason('src/app.min.js')).toBe('压缩产物');
    expect(reviewExclusionReason('node_modules/pkg/index.js')).toBe('依赖目录');
    expect(reviewExclusionReason('assets/logo.png')).toBe('图片');
    expect(reviewExclusionReason('src/app.ts')).toBe('');
  });

  it('路径归一去除 a/ b/ 前缀与反斜杠', () => {
    expect(normalizeReviewPath('b/src\\a.ts')).toBe('src/a.ts');
    expect(normalizeReviewPath('a/src/a.ts')).toBe('src/a.ts');
    expect(normalizeReviewPath('"b/foo bar.txt"')).toBe('foo bar.txt');
  });
});

describe('getRecommendedReviewAgentCount', () => {
  /** 构造指定行数与文件数的快照 */
  function snapshot(lines: number, files: number) {
    return {
      files: Array.from({ length: files }, (_, index) => ({
        path: `src/${index}.ts`,
        linesAdded: index === 0 ? lines : 0,
        linesRemoved: 0,
        rawDiff: '',
      })),
      excluded: [],
      totalAdded: lines,
      totalRemoved: 0,
      rawDiff: '',
    };
  }

  it('无文件返回 0', () => {
    expect(getRecommendedReviewAgentCount(snapshot(0, 0))).toBe(0);
  });

  it('小 diff 单代理', () => {
    expect(getRecommendedReviewAgentCount(snapshot(10, 1))).toBe(1);
    expect(getRecommendedReviewAgentCount(snapshot(10, 2))).toBe(1);
  });

  it('按规模逐级扩展', () => {
    expect(getRecommendedReviewAgentCount(snapshot(150, 3))).toBe(2);
    expect(getRecommendedReviewAgentCount(snapshot(800, 9))).toBe(3);
    expect(getRecommendedReviewAgentCount(snapshot(3_000, 20))).toBe(8);
    expect(getRecommendedReviewAgentCount(snapshot(6_000, 30))).toBe(16);
  });
});

describe('shouldInlineReviewDiff', () => {
  it('超字符或文件上限不内联', () => {
    const small = { files: [{ path: 'a', linesAdded: 1, linesRemoved: 0, rawDiff: '' }], excluded: [], totalAdded: 1, totalRemoved: 0, rawDiff: 'x' };
    expect(shouldInlineReviewDiff(small)).toBe(true);
    expect(shouldInlineReviewDiff({ ...small, rawDiff: 'x'.repeat(50_001) })).toBe(false);
    expect(
      shouldInlineReviewDiff({
        ...small,
        files: Array.from({ length: 21 }, (_, index) => ({
          path: `${index}`,
          linesAdded: 1,
          linesRemoved: 0,
          rawDiff: '',
        })),
      }),
    ).toBe(false);
  });
});

describe('getReviewDiffPreview', () => {
  it('跳过文件头与 hunk 头', () => {
    const preview = getReviewDiffPreview(SAMPLE_DIFF, 10);
    expect(preview.split('\n')).toEqual([' keep', '-old', '+new', '+added', '-a', '+b']);
  });
});

describe('isSensitiveReviewPath', () => {
  it('识别密钥与凭据路径', () => {
    expect(isSensitiveReviewPath('.env')).toBe(true);
    expect(isSensitiveReviewPath('config/.env.local')).toBe(true);
    expect(isSensitiveReviewPath('certs/server.pem')).toBe(true);
    expect(isSensitiveReviewPath('id_rsa')).toBe(true);
    expect(isSensitiveReviewPath('.npmrc')).toBe(true);
    expect(isSensitiveReviewPath('src/app.ts')).toBe(false);
  });
});

describe('chunkReviewFiles', () => {
  it('按行数均衡分片且不丢文件', () => {
    const files = Array.from({ length: 6 }, (_, index) => ({
      path: `src/${index}.ts`,
      linesAdded: (index + 1) * 10,
      linesRemoved: 0,
      rawDiff: '',
    }));
    const groups = chunkReviewFiles(files, 3);
    expect(groups).toHaveLength(3);
    expect(groups.flat().map((file) => file.path).sort()).toEqual(files.map((file) => file.path).sort());
  });

  it('分片数不超过文件数', () => {
    const files = [{ path: 'a.ts', linesAdded: 1, linesRemoved: 0, rawDiff: '' }];
    expect(chunkReviewFiles(files, 8)).toHaveLength(1);
    expect(chunkReviewFiles([], 4)).toEqual([]);
  });
});
