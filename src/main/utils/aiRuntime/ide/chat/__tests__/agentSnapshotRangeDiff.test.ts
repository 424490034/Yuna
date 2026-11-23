// info 快照 diff：10k 行文件单点编辑只生成局部 hunk，LCS 超预算回退仍可正确应用
import {
  applyUnifiedDiff,
  buildRangeUnifiedDiff,
  buildUnifiedDiff,
} from '../agentSnapshotCore';

/** 生成指定行数文本 */
function buildLines(lines: number): string[] {
  return Array.from({ length: lines }, (_, index) => `line-${index}`);
}

describe('buildUnifiedDiff 大文件单点编辑', () => {
  it('10k 行文件只输出改动邻域 hunk 且应用后精确还原', () => {
    const before = buildLines(10_000);
    const after = [...before];
    after[8_000] = 'line-8000-changed';
    const diff = buildUnifiedDiff('src/large.ts', before.join('\n'), after.join('\n'));
    expect(diff).toContain('-line-8000');
    expect(diff).toContain('+line-8000-changed');
    expect(diff).not.toContain('line-0');
    expect(diff.length).toBeLessThan(2_000);
    const applied = applyUnifiedDiff(before.join('\n'), diff);
    expect(applied.ok).toBe(true);
    expect(applied.content).toBe(after.join('\n'));
  });

  it('多 hunk 且前置删除时 new 行号按新侧累计（应用回归）', () => {
    const before = buildLines(20);
    const after = before.filter((_, index) => index !== 1);
    after[14] = 'line-16-changed';
    const diff = buildUnifiedDiff('src/multi.ts', before.join('\n'), after.join('\n'));
    const applied = applyUnifiedDiff(before.join('\n'), diff);
    expect(applied.ok).toBe(true);
    expect(applied.content).toBe(after.join('\n'));
  });

  it('LCS 单元格超预算：中段退化为区间替换但仍可正确应用', () => {
    const before = buildLines(3_000);
    const after = before.map((_, index) => `replacement-${index}`);
    const diff = buildUnifiedDiff('src/rewrite.ts', before.join('\n'), after.join('\n'), {
      maxLcsCells: 10_000,
    });
    expect(diff).toContain('-line-0');
    expect(diff).toContain('+replacement-0');
    const applied = applyUnifiedDiff(before.join('\n'), diff);
    expect(applied.ok).toBe(true);
    expect(applied.content).toBe(after.join('\n'));
  });
});

describe('buildRangeUnifiedDiff 已知编辑区间', () => {
  it('1k/10k 行精确区间 diff 只含目标行与上下文', () => {
    for (const lines of [1_000, 10_000]) {
      const before = buildLines(lines);
      const target = lines - 100;
      const diff = buildRangeUnifiedDiff('src/range.ts', before.join('\n'), [
        { startLine: target, oldLineCount: 1, newLines: [`changed-${target}`] },
      ]);
      expect(diff).toContain(`-line-${target - 1}`);
      expect(diff).toContain(`+changed-${target}`);
      expect(diff).not.toContain('line-0');
      const after = [...before];
      after[target - 1] = `changed-${target}`;
      const applied = applyUnifiedDiff(before.join('\n'), diff);
      expect(applied.ok).toBe(true);
      expect(applied.content).toBe(after.join('\n'));
    }
  });

  it('删除区间（新行数为 0）生成纯删除 hunk 且应用正确', () => {
    const before = buildLines(50);
    const diff = buildRangeUnifiedDiff('src/delete.ts', before.join('\n'), [
      { startLine: 20, oldLineCount: 2, newLines: [] },
    ]);
    expect(diff).toContain('-line-19');
    expect(diff).toContain('-line-20');
    const expected = before.filter((_, index) => index !== 19 && index !== 20);
    const applied = applyUnifiedDiff(before.join('\n'), diff);
    expect(applied.ok).toBe(true);
    expect(applied.content).toBe(expected.join('\n'));
  });
});
