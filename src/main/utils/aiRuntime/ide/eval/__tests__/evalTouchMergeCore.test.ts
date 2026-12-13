// info eval 改动与 git diff 改动合并语义测试
import { mergeEvalAndGitChanges } from '../evalTouchMergeCore';

describe('evalTouchMergeCore', () => {
  it('并集去重并分类来源', () => {
    const result = mergeEvalAndGitChanges({
      gitChangedPaths: ['src/a.ts', 'src/b.ts', './src/a.ts'],
      evalTouchedPaths: ['src/b.ts', 'src/c.ts'],
    });
    expect(result.paths).toEqual(['src/a.ts', 'src/b.ts', 'src/c.ts']);
    expect(result.both).toEqual(['src/b.ts']);
    expect(result.gitOnly).toEqual(['src/a.ts']);
    expect(result.evalOnly).toEqual(['src/c.ts']);
  });

  it('过滤仓库外与空值', () => {
    const result = mergeEvalAndGitChanges({
      gitChangedPaths: ['../outside.ts', '', 'src/a.ts'],
      evalTouchedPaths: ['/abs/path.ts'],
    });
    expect(result.paths).toEqual(['src/a.ts']);
    expect(result.evalOnly).toEqual([]);
  });

  it('归一化反斜杠路径', () => {
    const result = mergeEvalAndGitChanges({
      gitChangedPaths: ['src\\a.ts'],
      evalTouchedPaths: ['src/a.ts'],
    });
    expect(result.both).toEqual(['src/a.ts']);
  });
});
