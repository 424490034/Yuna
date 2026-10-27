/**
 * 遗留工作树清扫测试（A4.1）
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTempGitRepo, type TempGitRepo } from '../../../testing/tempGitRepo';
import { aiLogger } from '../../../../logger';
import { sweepOrphanWorktrees } from '../worktreeCleanup';
import { createGitWorktreeRunner } from '../gitWorktreeIsolation';

/** 目录修改时间拨到一小时前（绕过新近保护） */
function ageDir(dir: string): void {
  const past = new Date(Date.now() - 60 * 60 * 1000);
  utimesSync(dir, past, past);
}

describe('sweepOrphanWorktrees', () => {
  let repo: TempGitRepo;
  let baseDir: string;

  beforeEach(() => {
    repo = createTempGitRepo();
    repo.write('a.txt', 'base\n');
    repo.commit('初始');
    baseDir = mkdtempSync(path.join(tmpdir(), 'yuna-wt-sweep-'));
  });

  afterEach(() => {
    repo.cleanup();
    rmSync(baseDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('清理含 .git 特征的未注册孤儿目录', async () => {
    const orphan = path.join(baseDir, 'task-orphan-12345678');
    mkdirSync(orphan, { recursive: true });
    // 链接工作树遗留特征：.git 为指向真实 git 目录的文件
    writeFileSync(path.join(orphan, '.git'), 'gitdir: ../.git/worktrees/task-orphan\n', 'utf8');
    writeFileSync(path.join(orphan, 'x.txt'), 'x', 'utf8');
    ageDir(orphan);
    const result = await sweepOrphanWorktrees({ mainRoot: repo.dir, baseDir, activeDirs: new Set() });
    expect(result.removed).toEqual([orphan]);
    expect(existsSync(orphan)).toBe(false);
  });

  it('无 .git 特征的管理命名目录保留并告警', async () => {
    const warnSpy = jest.spyOn(aiLogger, 'warn').mockImplementation(() => undefined);
    // 命中管理命名正则但为外部自建目录（无 .git 特征），不应被递归删除
    const backup = path.join(baseDir, 'backup-20261027');
    mkdirSync(backup, { recursive: true });
    writeFileSync(path.join(backup, 'keep.txt'), 'keep', 'utf8');
    ageDir(backup);
    const result = await sweepOrphanWorktrees({ mainRoot: repo.dir, baseDir, activeDirs: new Set() });
    expect(result.removed).toEqual([]);
    expect(result.kept).toContain(backup);
    expect(existsSync(backup)).toBe(true);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(backup));
    warnSpy.mockRestore();
  });

  it('清理已注册但无活跃会话的遗留工作树', async () => {
    const runner = createGitWorktreeRunner({ mainRoot: repo.dir, mode: 'patch', baseDir });
    const prepared = await runner.prepare('stale');
    expect(prepared.ok).toBe(true);
    const dir = prepared.dir as string;
    ageDir(dir);
    const result = await sweepOrphanWorktrees({ mainRoot: repo.dir, baseDir, activeDirs: new Set() });
    expect(result.removed).toContain(dir);
    expect(existsSync(dir)).toBe(false);
    expect(repo.run(['worktree', 'list'])).not.toContain('stale-');
  });

  it('活跃、新近与非管理命名目录保留', async () => {
    const runner = createGitWorktreeRunner({ mainRoot: repo.dir, mode: 'patch', baseDir });
    const prepared = await runner.prepare('live');
    expect(prepared.ok).toBe(true);
    const activeDir = prepared.dir as string;
    ageDir(activeDir);
    // 新近目录（可能是并行进程刚建）与非常规命名目录均保留
    const fresh = path.join(baseDir, 'task-fresh-abcdef12');
    mkdirSync(fresh, { recursive: true });
    const foreign = path.join(baseDir, 'unrelated');
    mkdirSync(foreign, { recursive: true });
    const result = await sweepOrphanWorktrees({
      mainRoot: repo.dir,
      baseDir,
      activeDirs: new Set([activeDir]),
    });
    expect(result.removed).toEqual([]);
    expect(existsSync(activeDir)).toBe(true);
    expect(existsSync(fresh)).toBe(true);
    expect(existsSync(foreign)).toBe(true);
  });

  it('管理目录缺失时返回空结果', async () => {
    const result = await sweepOrphanWorktrees({
      mainRoot: repo.dir,
      baseDir: path.join(baseDir, 'missing'),
      activeDirs: new Set(),
    });
    expect(result).toEqual({ removed: [], kept: [] });
  });
});
