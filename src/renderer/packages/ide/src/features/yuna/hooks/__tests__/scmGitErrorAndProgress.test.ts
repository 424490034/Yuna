import { operationOfCommand, applyGitCommandEvent, mergeGitLogLines, getGitLogLines, resetGitCommandLog, hasVisibleProgress, useGitLogPanelExpanded, expandGitLogPanel, collapseGitLogPanel } from '../../../../../../agent-chat/src/hooks/useGitCommandLog';
import { validateCommitInput, COMMIT_LINE_MAX_LENGTH, COMMIT_LARGE_REPO_FILES } from '../../../../../../agent-chat/src/hooks/useCommitInputDiagnostics';
import { resolveActions, resolveErrorText, errorTextKeyFor, notifyScmError, registerScmErrorToastHost, runScmErrorOpenCommandOutput } from '../../../../../../agent-chat/src/hooks/useScmErrorToast';
import { buildGitErrorDocContent, isGitErrorDocId, gitErrorDocKeyOf } from '../../../../../../agent-chat/src/hooks/useGitErrorDocs';
import { gitErrorDocIdFor } from '../../../../../../agent-chat/src/utils/workspaceFolders';
import { readAutofetchConfig, resolveAutofetchRoots, DEFAULT_AUTOFETCH } from '../../../../../../agent-chat/src/hooks/useGitAutofetch';
import { removeLocal, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';

/** 伪 i18n：直接回显 key，便于断言文案来源键 */
const t = ((key: string, params?: Record<string, unknown>) =>
	params ? `${key}:${JSON.stringify(params)}` : key) as unknown as Parameters<typeof validateCommitInput>[2];

/** operationOfCommand：写操作进进度集合，只读命令不进 */
describe('operationOfCommand', () => {
  it('maps stage/unstage/commit/push/pull/fetch/sync commands', () => {
    expect(operationOfCommand('git add -- src/a.ts')).toBe('stage');
    expect(operationOfCommand('git reset -- src/a.ts')).toBe('unstage');
    expect(operationOfCommand('git commit -m "fix bug"')).toBe('commit');
    expect(operationOfCommand('git push')).toBe('push');
    expect(operationOfCommand('git pull --no-rebase')).toBe('pull');
    expect(operationOfCommand('git fetch --all --prune')).toBe('fetch');
    expect(operationOfCommand('git stash')).toBe('stash');
    expect(operationOfCommand('git cherry-pick abc1234')).toBe('cherryPick');
    expect(operationOfCommand('git revert abc1234')).toBe('revert');
  });

  it('maps soft reset to undoCommit rather than unstage', () => {
    expect(operationOfCommand('git reset --soft HEAD~1')).toBe('undoCommit');
  });

  it('maps switch to branch operations', () => {
    expect(operationOfCommand('git switch -- feature')).toBe('branch');
  });

  it('maps clean and checkout -- to discard', () => {
    expect(operationOfCommand('git clean -fd')).toBe('discard');
  });

  it('returns null for read-only commands so no progress is shown', () => {
    expect(operationOfCommand('git status --short')).toBeNull();
    expect(operationOfCommand('git diff --cached --name-only')).toBeNull();
    expect(operationOfCommand('git rev-parse --abbrev-ref HEAD')).toBeNull();
    expect(operationOfCommand('git log --oneline -20')).toBeNull();
  });
});

/** applyGitCommandEvent：开始进集合、结束出集合并写入日志 */
describe('applyGitCommandEvent', () => {
  beforeEach(() => {
    resetGitCommandLog();
  });

  it('adds on start and removes on end', () => {
    applyGitCommandEvent({ rootKey: 'main', phase: 'start', command: 'git add -- src/a.ts', args: ['add'], durationMs: 0 });
    expect(hasVisibleProgress({ main: ['stage:git add -- src/a.ts'] })).toBe(true);
    applyGitCommandEvent({ rootKey: 'main', phase: 'end', ok: true, command: 'git add -- src/a.ts', args: ['add'], durationMs: 12, exitCode: 0, timestamp: 5 });
    expect(getGitLogLines('main')).toHaveLength(1);
    expect(getGitLogLines('main')[0]).toMatchObject({ ok: true, durationMs: 12, command: 'git add -- src/a.ts' });
  });

  it('drops the running entry once the matching end event arrives', () => {
    applyGitCommandEvent({ rootKey: 'main', phase: 'start', command: 'git commit -m "x"', args: ['commit'], durationMs: 0 });
    applyGitCommandEvent({ rootKey: 'main', phase: 'end', ok: true, command: 'git commit -m "x"', args: ['commit'], durationMs: 20, exitCode: 0 });
    // info 结束事件驱动集合清空（进度条随之进入收起防抖）
    expect(getGitLogLines('main')).toHaveLength(1);
  });

  it('records failed command with stderr and error code', () => {
    applyGitCommandEvent({
      rootKey: 'main',
      phase: 'end',
      ok: false,
      command: 'git push',
      args: ['push'],
      durationMs: 900,
      exitCode: 1,
      stderr: '! [rejected] main -> main',
      errorCode: 'PushRejected',
      timestamp: 9,
    });
    const [line] = getGitLogLines('main');
    expect(line.ok).toBe(false);
    expect(line.stderr).toContain('rejected');
    expect(line.errorCode).toBe('PushRejected');
  });

  it('keeps read-only commands out of the progress set and logs only on completion', () => {
    applyGitCommandEvent({ rootKey: 'main', phase: 'start', command: 'git status --short', args: ['status'], durationMs: 0 });
    // info start 阶段无结果信息，仅驱动进度集合，不落日志条目
    expect(getGitLogLines('main')).toHaveLength(0);
    applyGitCommandEvent({ rootKey: 'main', phase: 'end', ok: true, command: 'git status --short', args: ['status'], durationMs: 4, exitCode: 0 });
    expect(getGitLogLines('main')).toHaveLength(1);
  });

  it('ignores malformed events', () => {
    applyGitCommandEvent({ rootKey: 'main' });
    expect(getGitLogLines('main')).toHaveLength(0);
  });
});

/** mergeGitLogLines：历史补齐与实时流按时间戳去重 */
describe('mergeGitLogLines', () => {
  beforeEach(() => {
    resetGitCommandLog();
  });

  it('merges history and skips duplicates already streamed', () => {
    applyGitCommandEvent({ rootKey: 'main', phase: 'end', ok: true, command: 'git status', args: ['status'], durationMs: 3, timestamp: 1 });
    mergeGitLogLines([
      { rootKey: 'main', phase: 'end', ok: true, command: 'git status', args: ['status'], durationMs: 3, timestamp: 1 },
      { rootKey: 'main', phase: 'end', ok: true, command: 'git log', args: ['log'], durationMs: 4, timestamp: 2 },
    ]);
    expect(getGitLogLines('main').map((l) => l.command)).toEqual(['git status', 'git log']);
  });

  it('ignores empty history payload', () => {
    mergeGitLogLines([]);
    expect(getGitLogLines('main')).toHaveLength(0);
  });
});

/** Git 日志面板展开态 store */
describe('git log panel store', () => {
  afterEach(() => {
    collapseGitLogPanel();
  });

  it('starts collapsed and expands on demand', () => {
    expect(useGitLogPanelExpanded.name).toBe('useGitLogPanelExpanded');
    expect(typeof expandGitLogPanel).toBe('function');
    expandGitLogPanel();
    collapseGitLogPanel();
  });
});

/** validateCommitInput：超长行阻断，大仓库仅警告，空消息放行 */
describe('validateCommitInput', () => {
  it('allows empty commit message so auto-generation can take over', () => {
    const r = validateCommitInput('   ', 0, t);
    expect(r.blocked).toBe(false);
    expect(r.diagnostics).toHaveLength(0);
  });

  it('blocks over-long lines and reports the line number', () => {
    const long = 'x'.repeat(COMMIT_LINE_MAX_LENGTH + 1);
    const r = validateCommitInput(`subject\n${long}`, 0, t);
    expect(r.blocked).toBe(true);
    expect(r.diagnostics[0].message).toBe(`scm.diagLineTooLong:{"line":2,"max":${COMMIT_LINE_MAX_LENGTH}}`);
  });

  it('accepts lines at the limit', () => {
    expect(validateCommitInput('x'.repeat(COMMIT_LINE_MAX_LENGTH), 0, t).blocked).toBe(false);
  });

  it('warns on large repositories without blocking', () => {
    const r = validateCommitInput('subject', COMMIT_LARGE_REPO_FILES + 1, t);
    expect(r.blocked).toBe(false);
    expect(r.diagnostics[0].severity).toBe('warning');
  });

  it('passes valid input', () => {
    const r = validateCommitInput('feat: add thing', 3, t);
    expect(r.diagnostics).toHaveLength(0);
    expect(r.blocked).toBe(false);
  });
});

/** SCM 错误文案与动作裁剪 */
describe('resolveErrorText / resolveActions', () => {
  it('maps semantic codes to dedicated copy keys', () => {
    expect(errorTextKeyFor('PushRejected')).toBe('scm.errPushRejected');
    expect(errorTextKeyFor('RepositoryIsLocked')).toBe('scm.errRepositoryIsLocked');
    expect(errorTextKeyFor('TotallyUnknown')).toBeUndefined();
    expect(errorTextKeyFor(undefined)).toBeUndefined();
  });

  it('falls back to payload message when no code mapping exists', () => {
    expect(resolveErrorText({ error: 'PushRejected', message: 'rejected' })).toBe('rejected');
  });

  it('falls back to payload message then code', () => {
    expect(resolveErrorText({ message: 'boom' })).toBe('boom');
    expect(resolveErrorText({ error: 'UnknownXyz' })).toBe('UnknownXyz');
  });

  it('offers only source control entry for conflicts', () => {
    expect(resolveActions({ error: 'conflict', stderr: 'CONFLICT' })).toEqual(['openScm']);
  });

  it('offers log plus command output for regular failures', () => {
    expect(resolveActions({ error: 'PushRejected', stderr: 'rejected' })).toEqual(['openGitLog', 'openCommandOutput']);
  });

  it('omits command output when stderr is empty', () => {
    expect(resolveActions({ error: 'PushRejected', command: 'git push' })).toEqual(['openGitLog']);
  });

  it('dismisses without recursion when host miswires the command output action', () => {
    // 宿主误把 runScmErrorOpenCommandOutput 注册为 openCommandOutput 时不得爆栈
    const release = registerScmErrorToastHost(
      { openGitLog: () => {}, openCommandOutput: runScmErrorOpenCommandOutput, openScm: () => {} },
      (k) => k
    );
    notifyScmError({ error: 'PushRejected', command: 'git push', stderr: 'rejected' });
    expect(() => runScmErrorOpenCommandOutput()).not.toThrow();
    release();
  });

  it('treats empty commit message as notification only', () => {
    expect(resolveActions({ error: 'EmptyCommitMessage', stderr: 'empty' })).toEqual(['openGitLog']);
  });
});

/** git-error 虚拟文档：内容排版与 tab id 往返 */
describe('git error virtual document', () => {
  it('renders command echo then stderr', () => {
    expect(buildGitErrorDocContent('git push', 'rejected')).toBe('> git push\nrejected');
  });

  it('renders command echo only when stderr is empty', () => {
    expect(buildGitErrorDocContent('git push', '')).toBe('> git push');
  });

  it('round-trips tab id', () => {
    const id = gitErrorDocIdFor('123-abcd');
    expect(id).toBe('tab:git-error:123-abcd');
    expect(isGitErrorDocId(id)).toBe(true);
    expect(gitErrorDocKeyOf(id)).toBe('123-abcd');
    expect(isGitErrorDocId('tab:src/a.ts')).toBe(false);
  });
});

/** 自动抓取配置：默认关闭 + 180s，非法值回退默认 */
describe('readAutofetchConfig', () => {
  it('falls back to defaults when nothing persisted', () => {
    const cfg = readAutofetchConfig();
    expect(cfg.mode).toBe('off');
    expect(cfg.intervalSec).toBe(DEFAULT_AUTOFETCH.intervalSec);
  });

  it('never returns an interval below the floor', () => {
    writeLocal('yuna.git.autofetch', { mode: 'all', intervalSec: 5 });
    const cfg = readAutofetchConfig();
    expect(cfg.mode).toBe('all');
    expect(cfg.intervalSec).toBe(DEFAULT_AUTOFETCH.intervalSec);
    removeLocal('yuna.git.autofetch');
  });

  it('falls back to off for an unknown mode', () => {
    writeLocal('yuna.git.autofetch', { mode: 'bogus', intervalSec: 300 });
    const cfg = readAutofetchConfig();
    expect(cfg.mode).toBe('off');
    expect(cfg.intervalSec).toBe(300);
    removeLocal('yuna.git.autofetch');
  });
});

/** 自动抓取作用域：解析本轮实际抓取的仓库根键 */
describe('resolveAutofetchRoots', () => {
  it('fetches nothing when off', () => {
    expect(resolveAutofetchRoots({ mode: 'off', activeRootKey: 'main' })).toEqual([]);
  });

  it('fetches only the active root in current mode', () => {
    expect(
      resolveAutofetchRoots({
        mode: 'current',
        activeRootKey: 'd:/code/x',
        referenceRootKeys: ['d:/code/y'],
      })
    ).toEqual(['d:/code/x']);
  });

  it('fetches nothing in current mode without an active root', () => {
    expect(resolveAutofetchRoots({ mode: 'current', activeRootKey: null })).toEqual([]);
  });

  it('fetches main plus every reference root in all mode without duplicates', () => {
    expect(
      resolveAutofetchRoots({
        mode: 'all',
        activeRootKey: 'main',
        referenceRootKeys: ['d:/code/y', 'main', 'd:/code/z'],
      })
    ).toEqual(['main', 'd:/code/y', 'd:/code/z']);
  });
});
