/**
 * 工作树隔离运行器接入后端测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createGitWorktreeBackend } from '../gitBackend';
import { createGitWorktreeRunner } from '../gitWorktreeIsolation';
import { gitIn } from './helpers/gitTestHelper';

/** 创建真实临时目录 */
async function tempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** 初始化带初始提交的仓库 */
async function initRepo(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  gitIn(dir, ['init', '-b', 'main']);
  gitIn(dir, ['config', 'core.autocrlf', 'false']);
  gitIn(dir, ['config', 'user.name', 'Fixture']);
  gitIn(dir, ['config', 'user.email', 'fixture@example.com']);
  await fs.writeFile(path.join(dir, 'a.txt'), 'base', 'utf8');
  gitIn(dir, ['add', '-A']);
  gitIn(dir, ['commit', '-m', 'init']);
}

describe('gitWorktreeIsolation + 后端', () => {
  it('后端创建工作树并在成功后按基线合入并清理', async () => {
    const base = await tempDir('wt-backend-patch-');
    const repo = path.join(base, 'repo');
    const wtRoot = path.join(base, 'worktrees');
    try {
      await initRepo(repo);
      const runner = createGitWorktreeRunner({
        mainRoot: repo,
        baseDir: wtRoot,
        backend: createGitWorktreeBackend({ baseDir: wtRoot }),
      });
      const prepared = await runner.prepare('t1');
      expect(prepared.ok).toBe(true);
      expect(prepared.dir).toBeDefined();
      expect(gitIn(prepared.dir as string, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toMatch(/^yuna\/t1-/);
      await fs.writeFile(path.join(prepared.dir as string, 'a.txt'), 'patched', 'utf8');
      const finalized = await runner.finalize({ dir: prepared.dir as string, taskId: 't1', success: true });
      expect(finalized.ok).toBe(true);
      expect(finalized.retained).toBe(false);
      expect(await fs.readFile(path.join(repo, 'a.txt'), 'utf8')).toBe('patched');
      await expect(fs.access(prepared.dir as string)).rejects.toBeDefined();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('失败时由后端清理工作树', async () => {
    const base = await tempDir('wt-backend-fail-');
    const repo = path.join(base, 'repo');
    const wtRoot = path.join(base, 'worktrees');
    try {
      await initRepo(repo);
      const runner = createGitWorktreeRunner({
        mainRoot: repo,
        baseDir: wtRoot,
        backend: createGitWorktreeBackend({ baseDir: wtRoot }),
      });
      const prepared = await runner.prepare('t2');
      expect(prepared.ok).toBe(true);
      const finalized = await runner.finalize({ dir: prepared.dir as string, taskId: 't2', success: false });
      expect(finalized.ok).toBe(true);
      await expect(fs.access(prepared.dir as string)).rejects.toBeDefined();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });
});
