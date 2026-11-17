import {
  assertSafeBranchSegment,
  buildCreateBranchArgs,
  classifyGitFailure,
  countDiffLineStats,
  isBinaryDiffChunk,
  normalizeGitFailureMessage,
  parseBranchList,
  parseTrackingLocalBranch,
  parsePorcelainPath,
  repoRelToWsRel,
  splitUnifiedDiff,
  statusLabelFromXy,
  wsRelToRepoRel,
} from '../gitCore';

/** classifyGitFailure：git 未安装（ENOENT）归类为 missing */
describe('classifyGitFailure', () => {
  it('recognizes missing Git from ENOENT spawn errors', () => {
    const error = Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' });
    expect(classifyGitFailure(error)).toBe('missing');
    expect(normalizeGitFailureMessage(error, 'fallback')).toBe('Git is not installed');
  });

  it('recognizes missing Git from Windows "not recognized" errors', () => {
    const error = new Error("'git' is not recognized as an internal or external command");
    expect(classifyGitFailure(error)).toBe('missing');
    expect(normalizeGitFailureMessage(error, 'fallback')).toBe('Git is not installed');
  });

  it('recognizes non-repository errors from Git stderr text', () => {
    const error = Object.assign(new Error('Command failed'), {
      stderr: 'fatal: not a git repository (or any of the parent directories): .git',
    });
    expect(classifyGitFailure(error)).toBe('not_repo');
    expect(normalizeGitFailureMessage(error, 'fallback')).toBe(
      'Current workspace is not a Git repository',
    );
  });

  it('falls back for unrelated Git failures', () => {
    const error = new Error('permission denied');
    expect(classifyGitFailure(error)).toBe('unknown');
    expect(normalizeGitFailureMessage(error, 'fallback')).toBe('fallback');
  });
});

/** splitUnifiedDiff：按文件头切分全量 diff */
describe('splitUnifiedDiff', () => {
  it('splits multi-file unified diff by path', () => {
    const raw = `diff --git a/foo.txt b/foo.txt
--- a/foo.txt
+++ b/foo.txt
@@ -1 +1 @@
-old
+new
diff --git a/bar/baz.ts b/bar/baz.ts
--- a/bar/baz.ts
+++ b/bar/baz.ts
@@ -0,0 +1 @@
+hi
`;
    const m = splitUnifiedDiff(raw);
    expect(Object.keys(m).sort()).toEqual(['bar/baz.ts', 'foo.txt']);
    expect(m['foo.txt']).toContain('-old');
    expect(m['bar/baz.ts']).toContain('+hi');
  });

  it('returns empty map for blank input', () => {
    expect(splitUnifiedDiff('')).toEqual({});
    expect(splitUnifiedDiff('   \n  ')).toEqual({});
  });
});

/** countDiffLineStats：排除文件头与 hunk 头统计增删行 */
describe('countDiffLineStats', () => {
  it('counts additions and deletions excluding headers', () => {
    const diff = [
      'diff --git a/a.txt b/a.txt',
      '--- a/a.txt',
      '+++ b/a.txt',
      '@@ -1,2 +1,2 @@',
      '-removed',
      '-removed2',
      '+added',
      ' context',
    ].join('\n');
    expect(countDiffLineStats(diff)).toEqual({ additions: 1, deletions: 2 });
  });
});

/** statusLabelFromXy：porcelain XY → 徽标字母 */
describe('statusLabelFromXy', () => {
  it('maps untracked and ignored specially', () => {
    expect(statusLabelFromXy('??')).toBe('U');
    expect(statusLabelFromXy('!!')).toBe('I');
  });

  it('prefers index letter over worktree letter by M>D>A>R>C>U>T priority', () => {
    expect(statusLabelFromXy(' M')).toBe('M');
    expect(statusLabelFromXy('M ')).toBe('M');
    expect(statusLabelFromXy(' D')).toBe('D');
    expect(statusLabelFromXy('A ')).toBe('A');
    expect(statusLabelFromXy('R ')).toBe('R');
    expect(statusLabelFromXy(' U')).toBe('U');
    expect(statusLabelFromXy(' T')).toBe('T');
  });

  it('returns bullet for unrecognized xy', () => {
    expect(statusLabelFromXy('  ')).toBe('•');
  });
});

/** isBinaryDiffChunk：仅行首元数据行判定 binary，diff 内容行的字样不得自匹配 */
describe('isBinaryDiffChunk', () => {
  it('detects git binary metadata lines at line start', () => {
    expect(isBinaryDiffChunk('diff --git a/x.png b/x.png\nBinary files a/x.png and b/x.png differ\n')).toBe(true);
    expect(isBinaryDiffChunk('diff --git a/x.bin b/x.bin\nGIT binary patch\n')).toBe(true);
  });

  it('does not self-match code lines containing the literal pattern text', () => {
    // diff 增删行有 +/- 前缀，"Binary files ... differ" 作为代码内容出现时不应命中
    const chunk = [
      'diff --git a/gitRpc.ts b/gitRpc.ts',
      '--- a/gitRpc.ts',
      '+++ b/gitRpc.ts',
      '@@ -1,3 +1,4 @@',
      '+        if (/Binary files .* differ/i.test(chunk)) {',
      '+        return /GIT binary patch/i.test(chunk);',
      ' const x = 1;',
    ].join('\n');
    expect(isBinaryDiffChunk(chunk)).toBe(false);
  });
});

/** parsePorcelainPath：重命名箭头取目标路径 + 引号剥离 */
describe('parsePorcelainPath', () => {
  it('takes rename target after arrow', () => {
    expect(parsePorcelainPath('old.txt -> new.txt')).toBe('new.txt');
  });

  it('strips wrapping quotes', () => {
    expect(parsePorcelainPath('"a \\"quoted\\" file.txt"')).toBe('a "quoted" file.txt');
  });
});

/** repoRelToWsRel / wsRelToRepoRel：工作区与仓库视角路径互逆映射 */
describe('repoRelToWsRel / wsRelToRepoRel', () => {
  const root = 'D:/ws';
  const subTop = 'D:/ws/packages/app';

  it('returns identity when workspace equals repo root', () => {
    expect(repoRelToWsRel('src/a.ts', root, root)).toBe('src/a.ts');
    expect(wsRelToRepoRel('src/a.ts', root, root)).toBe('src/a.ts');
  });

  it('maps repo-relative path into workspace view for nested repos', () => {
    expect(repoRelToWsRel('src/a.ts', root, subTop)).toBe('packages/app/src/a.ts');
    expect(wsRelToRepoRel('packages/app/src/a.ts', root, subTop)).toBe('src/a.ts');
  });

  it('returns null for paths outside workspace', () => {
    expect(repoRelToWsRel('../../../outside.txt', root, subTop)).toBeNull();
  });
});

/** assertSafeBranchSegment：分支名防 git 选项注入 */
describe('assertSafeBranchSegment', () => {
  it('passes through normal branch names', () => {
    expect(assertSafeBranchSegment('feature/x-1')).toBe('feature/x-1');
  });

  it('rejects empty, option-like, range and control-char names', () => {
    expect(() => assertSafeBranchSegment('')).toThrow();
    expect(() => assertSafeBranchSegment('-oProxyCommand=calc')).toThrow();
    expect(() => assertSafeBranchSegment('a..b')).toThrow();
    expect(() => assertSafeBranchSegment('a\nb')).toThrow();
    expect(() => assertSafeBranchSegment('x'.repeat(241))).toThrow();
  });
});

/** parseBranchList：branch --list 输出解析（当前分支星标 / detached 行排除） */
describe('parseBranchList', () => {
  it('extracts current branch from star marker and excludes detached lines', () => {
    const out = ['  main', '* feature/a', '  (HEAD detached at abc1234)', '  dev'].join('\n');
    expect(parseBranchList(out)).toEqual({ branches: ['main', 'feature/a', 'dev'], current: 'feature/a' });
  });

  it('falls back to empty current when no star line', () => {
    expect(parseBranchList(['  main'].join('\n'))).toEqual({ branches: ['main'], current: '' });
  });
});

/** buildCreateBranchArgs：新建分支参数不含 -- 分隔符（git 会把 -c 之后的 -- 当成分支名） */
describe('parseTrackingLocalBranch', () => {
  it('picks the local branch whose upstream equals the remote ref', () => {
    const out = ['main\torigin/main', 'feature\torigin/feature', 'dev\t'].join('\n');
    expect(parseTrackingLocalBranch(out, 'origin/feature')).toBe('feature');
  });

  it('returns undefined when no local branch tracks the remote ref', () => {
    const out = ['main\torigin/main', 'dev\t'].join('\n');
    expect(parseTrackingLocalBranch(out, 'origin/feature')).toBeUndefined();
  });
});

describe('buildCreateBranchArgs', () => {
  it('builds switch -c args without the separator', () => {
    expect(buildCreateBranchArgs('feat/x')).toEqual(['switch', '-c', 'feat/x']);
  });

  it('appends start point after the branch name', () => {
    expect(buildCreateBranchArgs('feat/x', 'abc1234')).toEqual(['switch', '-c', 'feat/x', 'abc1234']);
  });

  it('omits start point when null', () => {
    expect(buildCreateBranchArgs('feat/x', null)).toEqual(['switch', '-c', 'feat/x']);
  });
});
