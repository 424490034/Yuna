/**
 * 下一轮内核件单测（编排侧）：隔离执行 git 回灌 / 子代理复活
 */
import {
  createIsolationWorktree,
  mergeIsolatedChanges,
  renderIsolationSummary,
  resolveGitRoot,
  type GitExec,
} from '../isolationGitCore';
import {
  createPersistedSubagentReviverFactory,
  persistedAgentDefinition,
  planReviveBatch,
} from '../subagentReviveCore';

/** 构造按脚本返回结果的执行器 */
function makeExec(script: Record<string, { code: number; stdout?: string; stderr?: string }>): {
  exec: GitExec;
  calls: string[][];
} {
  const calls: string[][] = [];
  const exec: GitExec = async (args) => {
    calls.push(args);
    const key = args[0];
    const result = script[key] ?? { code: 1, stderr: 'unexpected' };
    return { code: result.code, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  };
  return { exec, calls };
}

describe('隔离执行 · git 回灌', () => {
  it('解析仓库根', async () => {
    const { exec } = makeExec({ 'rev-parse': { code: 0, stdout: 'D:/repo\n' } });
    expect(await resolveGitRoot(exec, 'D:/repo/sub')).toBe('D:/repo');
  });

  it('非 git 仓库返回 null', async () => {
    const { exec } = makeExec({ 'rev-parse': { code: 128, stderr: 'not a git repo' } });
    expect(await resolveGitRoot(exec, 'D:/x')).toBeNull();
  });

  it('工作树创建失败时复用既有分支', async () => {
    const calls: string[][] = [];
    const exec: GitExec = async (args) => {
      calls.push(args);
      if (calls.length === 1) {
        return { code: 128, stdout: '', stderr: 'exists' };
      }
      return { code: 0, stdout: '', stderr: '' };
    };
    const result = await createIsolationWorktree(exec, {
      mainRoot: 'D:/repo',
      isolationPath: 'D:/wt',
      branch: 'feat/x',
    });
    expect(result.ok).toBe(true);
    expect(calls[1]).toEqual(['worktree', 'add', 'D:/wt', 'feat/x']);
  });

  it('无变更时回灌成功且文件数为 0', async () => {
    const { exec } = makeExec({ diff: { code: 0, stdout: '' } });
    const outcome = await mergeIsolatedChanges(exec, { isolationPath: 'D:/wt', mainRoot: 'D:/repo' });
    expect(outcome.merged).toBe(true);
    expect(outcome.appliedFiles).toBe(0);
  });

  it('有变更时回灌并统计文件数', async () => {
    const patch = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n+1\n';
    const { exec } = makeExec({
      diff: { code: 0, stdout: patch },
      apply: { code: 0, stdout: '' },
    });
    const outcome = await mergeIsolatedChanges(exec, { isolationPath: 'D:/wt', mainRoot: 'D:/repo' });
    expect(outcome.merged).toBe(true);
    expect(outcome.appliedFiles).toBe(1);
  });

  it('补丁冲突时返回冲突文件', async () => {
    const patch = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n+1\n';
    const { exec } = makeExec({
      diff: { code: 0, stdout: patch },
      apply: { code: 1, stderr: 'error: x.ts: patch failed: x.ts:3' },
    });
    const outcome = await mergeIsolatedChanges(exec, { isolationPath: 'D:/wt', mainRoot: 'D:/repo' });
    expect(outcome.merged).toBe(false);
    expect(outcome.conflicts).toEqual(['x.ts']);
  });

  it('摘要包含回灌结果与冲突文件', () => {
    const summary = renderIsolationSummary({
      isolationPath: 'D:/wt',
      outcome: { merged: false, appliedFiles: 0, conflicts: ['a.ts'], message: '冲突' },
    });
    expect(summary).toContain('D:/wt');
    expect(summary).toContain('a.ts');
  });
});

describe('子代理复活', () => {
  const available = (name: string): boolean => name !== 'gone_tool';

  it('任务与工具齐备时可续跑', () => {
    const definition = persistedAgentDefinition(
      'explore',
      { task: '继续探索', tools: ['read_file'], systemPrompt: 'sys' },
      available,
    );
    expect(definition.resumable).toBe(true);
    expect(definition.systemPrompt).toEqual(['sys']);
  });

  it('工具已不可用时不可续跑并给出原因', () => {
    const definition = persistedAgentDefinition(
      'explore',
      { task: 't', tools: ['read_file', 'gone_tool'] },
      available,
    );
    expect(definition.resumable).toBe(false);
    expect(definition.reason).toContain('gone_tool');
  });

  it('任务或工具为空时不可续跑', () => {
    expect(persistedAgentDefinition('a', { task: '  ', tools: ['read_file'] }, available).reason).toContain('任务');
    expect(persistedAgentDefinition('a', { task: 't', tools: [] }, available).reason).toContain('工具');
  });

  it('工厂为可续跑定义追加时间去重名', () => {
    const factory = createPersistedSubagentReviverFactory({ isToolAvailable: available, now: () => 123 });
    const definition = factory('explore', { task: 't', tools: ['read_file'] });
    expect(definition.name).toBe('explore@123');
  });

  it('批量复活区分可续跑与废弃', () => {
    const factory = createPersistedSubagentReviverFactory({ isToolAvailable: available, now: () => 1 });
    const plan = planReviveBatch(
      [
        { displayName: 'a', init: { task: 't1', tools: ['read_file'] } },
        { displayName: 'b', init: { task: 't2', tools: ['gone_tool'] } },
      ],
      factory,
    );
    expect(plan.resumable).toHaveLength(1);
    expect(plan.discarded).toHaveLength(1);
  });
});
