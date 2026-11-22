/**
 * Git 工作树后端测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createGitWorktreeBackend } from '../gitBackend';
import { gitIn } from './helpers/gitTestHelper';

/** 创建真实临时目录 */
async function tempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** 初始化带初始提交的仓库 */
async function initRepo(dir: string): Promise<string> {
  await fs.mkdir(dir, { recursive: true });
  gitIn(dir, ['init', '-b', 'main']);
  gitIn(dir, ['config', 'core.autocrlf', 'false']);
  gitIn(dir, ['config', 'user.name', 'Fixture']);
  gitIn(dir, ['config', 'user.email', 'fixture@example.com']);
  await fs.writeFile(path.join(dir, 'a.txt'), 'a', 'utf8');
  gitIn(dir, ['add', '-A']);
  gitIn(dir, ['commit', '-m', 'init']);
  return gitIn(dir, ['rev-parse', 'HEAD']).trim();
}

describe('createGitWorktreeBackend', () => {
  it('创建链接工作树并可检查与移除', async () => {
    const base = await tempDir('git-backend-');
    const repo = path.join(base, 'repo');
    const wtRoot = path.join(base, 'worktrees');
    const backend = createGitWorktreeBackend({ baseDir: wtRoot });
    try {
      await initRepo(repo);
      const created = await backend.create({
        branch: 'feat/a',
        sourceCwd: repo,
        baseCommit: '',
        keptChanges: false,
      });
      expect(created.branch).toBe('feat/a');
      expect(gitIn(created.path, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('feat/a');
      const inspection = await backend.inspect(created);
      expect(inspection.checkoutPresent).toBe(true);
      expect(inspection.sourcePresent).toBe(true);
      expect(inspection.branchTip).toBeTruthy();
      await backend.remove(created, true);
      await expect(fs.access(created.path)).rejects.toBeDefined();
      // info moved=true 时保留分支
      expect(gitIn(repo, ['branch', '--list', 'feat/a']).trim()).toContain('feat/a');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('keepChanges 携带已跟踪与未跟踪改动', async () => {
    const base = await tempDir('git-backend-keep-');
    const repo = path.join(base, 'repo');
    const backend = createGitWorktreeBackend({ baseDir: path.join(base, 'worktrees') });
    try {
      await initRepo(repo);
      await fs.writeFile(path.join(repo, 'a.txt'), 'changed', 'utf8');
      await fs.writeFile(path.join(repo, 'new.txt'), 'untracked', 'utf8');
      const created = await backend.create({
        branch: 'feat/keep',
        sourceCwd: repo,
        baseCommit: '',
        keptChanges: true,
      });
      expect(created.keptChanges).toBe(true);
      expect(await fs.readFile(path.join(created.path, 'a.txt'), 'utf8')).toBe('changed');
      expect(await fs.readFile(path.join(created.path, 'new.txt'), 'utf8')).toBe('untracked');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('clone 请求执行真实独立检出并标记降级后端', async () => {
    const base = await tempDir('git-backend-clone-');
    const repo = path.join(base, 'repo');
    const backend = createGitWorktreeBackend({ baseDir: path.join(base, 'worktrees') });
    try {
      await initRepo(repo);
      const created = await backend.create({
        branch: 'feat/clone',
        sourceCwd: repo,
        baseCommit: '',
        keptChanges: false,
        clone: true,
      });
      expect(await fs.readdir(path.join(created.path, '.git'))).toBeDefined();
      expect(gitIn(created.path, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('feat/clone');
      expect(created.clonedWith).toBeDefined();
      if (created.clonedWith === 'rcopy') expect(created.cloneError).toBeDefined();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('拒绝已存在分支、非法分支与非 git 源', async () => {
    const base = await tempDir('git-backend-reject-');
    const repo = path.join(base, 'repo');
    const backend = createGitWorktreeBackend({ baseDir: path.join(base, 'worktrees') });
    try {
      await initRepo(repo);
      gitIn(repo, ['branch', 'dup']);
      await expect(
        backend.create({ branch: 'dup', sourceCwd: repo, baseCommit: '', keptChanges: false }),
      ).rejects.toThrow('分支已存在');
      await expect(
        backend.create({ branch: 'bad..branch', sourceCwd: repo, baseCommit: '', keptChanges: false }),
      ).rejects.toThrow('非法分支名');
      const plain = path.join(base, 'plain');
      await fs.mkdir(plain, { recursive: true });
      await expect(
        backend.create({ branch: 'ok', sourceCwd: plain, baseCommit: '', keptChanges: false }),
      ).rejects.toThrow('不是 git 仓库');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('列出来源位置与受管理条目', async () => {
    const base = await tempDir('git-backend-list-');
    const repo = path.join(base, 'repo');
    const wtRoot = path.join(base, 'worktrees');
    const backend = createGitWorktreeBackend({ baseDir: wtRoot });
    try {
      await initRepo(repo);
      const created = await backend.create({
        branch: 'feat/list',
        sourceCwd: repo,
        baseCommit: '',
        keptChanges: false,
      });
      const locations = await backend.locations(repo);
      expect(locations.some((item) => path.resolve(item.root) === path.resolve(created.path))).toBe(true);
      const managed = await backend.managed();
      expect(managed.map((entry) => entry.path)).toContain(created.path);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });
});
