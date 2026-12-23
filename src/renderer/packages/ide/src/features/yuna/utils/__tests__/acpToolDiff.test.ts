// info acpToolDiff 测试：diff 侧收集 / 纯 diff 判定 / 显示名

import { collectAcpDiffSides, isOnlyDiffContent, buildDiffDisplayName, buildUnifiedDiff } from '../../../../../../agent-chat/src/utils/acpToolDiff';

describe('collectAcpDiffSides', () => {
  it('仅收集 diff 项且路径非空', () => {
    const sides = collectAcpDiffSides([
      { type: 'diff', path: 'src/a.ts', oldText: 'a', newText: 'b' },
      { type: 'content', text: 'noise' },
      { type: 'diff', path: '' },
      { type: 'diff', path: 'src/c.ts' },
    ]);
    expect(sides).toEqual([
      { path: 'src/a.ts', oldText: 'a', newText: 'b' },
      { path: 'src/c.ts', oldText: '', newText: '' },
    ]);
  });

  it('空输入返回空', () => {
    expect(collectAcpDiffSides(undefined)).toEqual([]);
    expect(collectAcpDiffSides([])).toEqual([]);
  });
});

describe('isOnlyDiffContent', () => {
  it('全 diff 且非空为 true', () => {
    expect(isOnlyDiffContent([{ type: 'diff', path: 'a' }])).toBe(true);
    expect(isOnlyDiffContent([{ type: 'diff', path: 'a' }, { type: 'content', text: 'x' }])).toBe(false);
    expect(isOnlyDiffContent([])).toBe(false);
    expect(isOnlyDiffContent(undefined)).toBe(false);
  });
});

describe('buildDiffDisplayName', () => {
  it('取文件名并回退', () => {
    expect(buildDiffDisplayName('src/a/b.ts')).toBe('b.ts');
    expect(buildDiffDisplayName('C:\\a\\b.ts')).toBe('b.ts');
    expect(buildDiffDisplayName('')).toBe('Unknown file');
  });
});

describe('buildUnifiedDiff', () => {
  it('生成含文件头与增删行的统一 diff', () => {
    const diff = buildUnifiedDiff('a.ts', 'old line', 'new line');
    expect(diff).toContain('a.ts');
    expect(diff).toContain('-old line');
    expect(diff).toContain('+new line');
  });
});
