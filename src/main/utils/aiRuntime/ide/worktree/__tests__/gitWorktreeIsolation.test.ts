/**
 * Git 工作树隔离测试（W5.2）
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTempGitRepo, type TempGitRepo } from '../../../testing/tempGitRepo';
import { createGitWorktreeRunner } from '../gitWorktreeIsolation';

describe('createGitWorktreeRunner', () => {
  let repo: TempGitRepo;
  let baseDir: string;

  beforeEach(() => {
    repo = createTempGitRepo();
    repo.write('a.txt', 'base\n');
    repo.commit('初始');
    baseDir = mkdtempSync(path.join(tmpdir(), 'yuna-worktrees-'));
  });

  afterEach(() => {
    repo.cleanup();
    rmSync(baseDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('patch 模式：隔离运行后合入主工作区并清理', async () => {
    const runner = createGitWorktreeRunner({ mainRoot: repo.dir, mode: 'patch', baseDir });
    const prepared = await runner.prepare('task-1');
    expect(prepared.ok).toBe(true);
    const dir = prepared.dir as string;
    expect(existsSync(path.join(dir, 'a.txt'))).toBe(true);
    repo.write('ignored.txt', 'x');
    // 在隔离工作树内改动
    const { writeFileSync } = await import('node:fs');
    writeFileSync(path.join(dir, 'a.txt'), 'changed\n');
    const result = await runner.finalize({ dir, taskId: 'task-1', success: true });
    expect(result.ok).toBe(true);
    expect(readFileSync(path.join(repo.dir, 'a.txt'), 'utf8')).toBe('changed\n');
    expect(existsSync(dir)).toBe(false);
  });

  it('branch 模式：提交到隔离分支并保留分支', async () => {
    const runner = createGitWorktreeRunner({ mainRoot: repo.dir, mode: 'branch', baseDir });
    const prepared = await runner.prepare('task-2');
    expect(prepared.ok).toBe(true);
    const dir = prepared.dir as string;
    const { writeFileSync } = await import('node:fs');
    writeFileSync(path.join(dir, 'b.txt'), 'new\n');
    const result = await runner.finalize({ dir, taskId: 'task-2', success: true });
    expect(result.ok).toBe(true);
    expect(result.branch).toBeTruthy();
    expect(repo.run(['branch', '--list', result.branch as string]).trim()).toContain(result.branch as string);
    // info 分支模式成功后应已合回主分支
    expect(existsSync(path.join(repo.dir, 'b.txt'))).toBe(true);
  });

  it('失败时保留工作树', async () => {
    const runner = createGitWorktreeRunner({ mainRoot: repo.dir, mode: 'patch', baseDir });
    const prepared = await runner.prepare('task-3');
    const dir = prepared.dir as string;
    const result = await runner.finalize({ dir, taskId: 'task-3', success: false });
    expect(result.retained).toBe(true);
    expect(existsSync(dir)).toBe(true);
  });

  it('非 git 仓库返回明确原因', async () => {
    const plain = mkdtempSync(path.join(tmpdir(), 'yuna-plain-'));
    try {
      const runner = createGitWorktreeRunner({ mainRoot: plain, baseDir });
      const prepared = await runner.prepare('task-4');
      expect(prepared).toMatchObject({ ok: false, reason: 'not-git-repo' });
    } finally {
      rmSync(plain, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  });
});
