import { classifyGitErrorCode, formatGitCommand, gitErrorCodes } from '../gitCore';
import { appendGitLogEntry, clearGitLog, tailGitLog, GIT_LOG_MAX_ENTRIES } from '../gitLogBuffer';

/** classifyGitErrorCode：按 stderr 文本归类语义错误码 */
describe('classifyGitErrorCode', () => {
  it('classifies local changes overwrite as DirtyWorkTree', () => {
    const stderr = 'error: Your local changes to the following files would be overwritten by checkout:\n\tsrc/a.ts';
    expect(classifyGitErrorCode(stderr)).toBe(gitErrorCodes.DirtyWorkTree);
  });

  it('classifies rejected push as PushRejected', () => {
    const stderr = ' ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs to \'origin\'';
    expect(classifyGitErrorCode(stderr)).toBe(gitErrorCodes.PushRejected);
  });

  it('classifies protected branch rejection as ForcePushWithLeaseRejected', () => {
    const stderr = ' ! [remote rejected] main -> main (cannot push to a protected branch)';
    expect(classifyGitErrorCode(stderr)).toBe(gitErrorCodes.ForcePushWithLeaseRejected);
  });

  it('classifies credential prompts as AuthenticationFailed', () => {
    const stderr = "fatal: could not read Username for 'https://github.com': terminal prompts disabled";
    expect(classifyGitErrorCode(stderr)).toBe(gitErrorCodes.AuthenticationFailed);
  });

  it('classifies missing committer identity as NoUserNameConfigured', () => {
    const stderr = 'Author identity unknown\n\n*** Please tell me who you are.';
    expect(classifyGitErrorCode(stderr)).toBe(gitErrorCodes.NoUserNameConfigured);
  });

  it('classifies empty commit message abort', () => {
    expect(classifyGitErrorCode('Aborting commit due to empty commit message.')).toBe(
      gitErrorCodes.EmptyCommitMessage,
    );
  });

  it('classifies index lock contention as RepositoryIsLocked', () => {
    const stderr = "fatal: Unable to create 'D:/repo/.git/index.lock': File exists.";
    expect(classifyGitErrorCode(stderr)).toBe(gitErrorCodes.RepositoryIsLocked);
  });

  it('classifies ref lock contention as CantLockRef', () => {
    expect(classifyGitErrorCode("error: cannot lock ref 'refs/heads/main'")).toBe(gitErrorCodes.CantLockRef);
  });

  it('classifies merge conflicts', () => {
    const stderr = 'CONFLICT (content): Merge conflict in src/a.ts';
    expect(classifyGitErrorCode(stderr)).toBe(gitErrorCodes.Conflict);
  });

  it('classifies unresolved paths', () => {
    const stderr = 'error: you have unmerged paths.\nfatal: Exiting because of an unresolved conflict.';
    expect(classifyGitErrorCode(stderr)).toBe(gitErrorCodes.UnresolvedConflicts);
  });

  it('classifies cherry-pick needs-merge failure', () => {
    const stderr = "error: could not apply a1b2c3d... needs merge";
    expect(classifyGitErrorCode(stderr)).toBe(gitErrorCodes.CherryPickConflict);
  });

  it('classifies stash index conflicts', () => {
    const stderr = 'error: conflicts in index. try using --index';
    expect(classifyGitErrorCode(stderr)).toBe(gitErrorCodes.StashConflict);
  });

  it('classifies unrelated histories refusal', () => {
    expect(classifyGitErrorCode('fatal: refusing to merge unrelated histories')).toBe(
      gitErrorCodes.UnrelatedHistories,
    );
  });

  it('classifies branch already exists', () => {
    expect(classifyGitErrorCode("fatal: a branch named 'feature' already exists")).toBe(
      gitErrorCodes.BranchAlreadyExists,
    );
  });

  it('returns undefined for unrecognized or empty stderr', () => {
    expect(classifyGitErrorCode('')).toBeUndefined();
    expect(classifyGitErrorCode('   ')).toBeUndefined();
    expect(classifyGitErrorCode('something entirely unexpected')).toBeUndefined();
  });
});

/** formatGitCommand：命令回显（参数含空格时加引号） */
describe('formatGitCommand', () => {
  it('joins git with plain args', () => {
    expect(formatGitCommand(['status', '--short'])).toBe('git status --short');
  });

  it('quotes args containing spaces', () => {
    expect(formatGitCommand(['commit', '-m', 'fix bug'])).toBe('git commit -m "fix bug"');
  });
});

/** gitLogBuffer：按仓库分组、追加、容量截断与清空 */
describe('gitLogBuffer', () => {
  beforeEach(() => {
    clearGitLog();
  });

  it('appends entries per rootKey and tails in chronological order', () => {
    appendGitLogEntry({ rootKey: 'main', phase: 'start', command: 'git status', args: ['status'], durationMs: 0 });
    appendGitLogEntry({ rootKey: 'main', phase: 'end', ok: true, command: 'git status', args: ['status'], durationMs: 12 });
    appendGitLogEntry({ rootKey: 'ref-1', phase: 'end', ok: true, command: 'git log', args: ['log'], durationMs: 3 });

    expect(tailGitLog('main')).toHaveLength(2);
    expect(tailGitLog('main').map((e) => e.phase)).toEqual(['start', 'end']);
    expect(tailGitLog('ref-1')).toHaveLength(1);
    expect(tailGitLog('missing')).toEqual([]);
  });

  it('honors tail limit by keeping newest entries', () => {
    for (let i = 0; i < 5; i += 1) {
      appendGitLogEntry({ rootKey: 'main', phase: 'end', ok: true, command: `git c${i}`, args: [], durationMs: i });
    }
    const tailed = tailGitLog('main', 2);
    expect(tailed.map((e) => e.command)).toEqual(['git c3', 'git c4']);
  });

  it('truncates buffer at max capacity keeping newest entries', () => {
    for (let i = 0; i < GIT_LOG_MAX_ENTRIES + 25; i += 1) {
      appendGitLogEntry({ rootKey: 'main', phase: 'end', ok: true, command: `git c${i}`, args: [], durationMs: 0 });
    }
    const all = tailGitLog('main');
    expect(all).toHaveLength(GIT_LOG_MAX_ENTRIES);
    expect(all[all.length - 1].command).toBe(`git c${GIT_LOG_MAX_ENTRIES + 24}`);
  });

  it('truncates oversized output with omission notice', () => {
    const huge = 'x'.repeat(30_000);
    const entry = appendGitLogEntry({
      rootKey: 'main',
      phase: 'end',
      ok: false,
      command: 'git push',
      args: ['push'],
      durationMs: 5,
      stderr: huge,
    });
    expect((entry.stderr ?? '').length).toBeLessThan(huge.length);
    expect(entry.stderr).toContain('省略');
  });

  it('clears single root or all roots', () => {
    appendGitLogEntry({ rootKey: 'main', phase: 'end', ok: true, command: 'git a', args: [], durationMs: 0 });
    appendGitLogEntry({ rootKey: 'ref-1', phase: 'end', ok: true, command: 'git b', args: [], durationMs: 0 });
    clearGitLog('main');
    expect(tailGitLog('main')).toEqual([]);
    expect(tailGitLog('ref-1')).toHaveLength(1);
    clearGitLog();
    expect(tailGitLog('ref-1')).toEqual([]);
  });
});
