/**
 * Git 工作树隔离测试（W5.2 / A4.1）
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTempGitRepo, type TempGitRepo } from '../../../testing/tempGitRepo';
import { gitIn, initNestedRepo } from './helpers/gitTestHelper';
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

  it('patch 模式：基线后提交与未提交改动均纳入 patch', async () => {
    const runner = createGitWorktreeRunner({ mainRoot: repo.dir, mode: 'patch', baseDir });
    const prepared = await runner.prepare('task-base');
    expect(prepared.ok).toBe(true);
    const dir = prepared.dir as string;
    // 隔离内提交一个文件，再遗留一个未提交文件
    writeFileSync(path.join(dir, 'committed.txt'), 'c\n', 'utf8');
    gitIn(dir, ['add', '-A']);
    gitIn(dir, ['commit', '-m', 'agent commit']);
    writeFileSync(path.join(dir, 'dirty.txt'), 'd\n', 'utf8');
    const result = await runner.finalize({ dir, taskId: 'task-base', success: true });
    expect(result.ok).toBe(true);
    // 基线之后的变化（含隔离内提交）都应回到主工作区
    expect(existsSync(path.join(repo.dir, 'committed.txt'))).toBe(true);
    expect(existsSync(path.join(repo.dir, 'dirty.txt'))).toBe(true);
  });

  it('patch 模式：无变更时收尾成功且不产出 patch', async () => {
    const runner = createGitWorktreeRunner({ mainRoot: repo.dir, mode: 'patch', baseDir });
    const prepared = await runner.prepare('task-empty');
    const dir = prepared.dir as string;
    const result = await runner.finalize({ dir, taskId: 'task-empty', success: true });
    expect(result.ok).toBe(true);
    expect(result.patchPath).toBeUndefined();
    expect(existsSync(dir)).toBe(false);
  });

  it('branch 模式：无变更时不建分支不合并', async () => {
    const runner = createGitWorktreeRunner({ mainRoot: repo.dir, mode: 'branch', baseDir });
    const prepared = await runner.prepare('task-noflush');
    const dir = prepared.dir as string;
    const result = await runner.finalize({ dir, taskId: 'task-noflush', success: true });
    expect(result.ok).toBe(true);
    expect(result.branch).toBeUndefined();
    expect(result.message).toContain('无变更');
    expect(existsSync(dir)).toBe(false);
  });

  // info 全量套件并行时真实 git 嵌套仓采集易超 5s 默认预算，放宽到 30s
  it('patch 模式：嵌套仓变更采集并合入主区嵌套仓', async () => {
    // 主工作区先存在嵌套仓库（合入目标）
    const lib = path.join(repo.dir, 'vendor', 'lib');
    initNestedRepo(lib);
    const runner = createGitWorktreeRunner({ mainRoot: repo.dir, mode: 'patch', baseDir });
    const prepared = await runner.prepare('task-nested');
    expect(prepared.ok).toBe(true);
    const dir = prepared.dir as string;
    // 隔离内出现同名嵌套仓并产生变更
    initNestedRepo(path.join(dir, 'vendor', 'lib'));
    writeFileSync(path.join(dir, 'vendor', 'lib', 'agent.txt'), 'a\n', 'utf8');
    const result = await runner.finalize({ dir, taskId: 'task-nested', success: true });
    expect(result.ok).toBe(true);
    // 嵌套仓变更已合入主区嵌套仓并提交（主区嵌套仓状态干净）
    expect(existsSync(path.join(lib, 'agent.txt'))).toBe(true);
    const status = gitIn(lib, ['status', '--porcelain']);
    expect(status).not.toContain('agent.txt');
    expect(gitIn(lib, ['log', '--oneline'])).toContain('yuna: task-nested');
  }, 30_000);
});
