/**
 * 受管理 git 工作树发现与移除测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { managedGitWorktrees } from '../gitManaged';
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
  await fs.writeFile(path.join(dir, 'a.txt'), 'a', 'utf8');
  gitIn(dir, ['add', '-A']);
  gitIn(dir, ['commit', '-m', 'init']);
}

describe('managedGitWorktrees', () => {
  it('识别并移除真实链接工作树', async () => {
    const base = await tempDir('git-managed-');
    const repo = path.join(base, 'repo');
    const wtRoot = path.join(base, 'worktrees');
    const target = path.join(wtRoot, 'feat');
    try {
      await initRepo(repo);
      await fs.mkdir(wtRoot, { recursive: true });
      gitIn(repo, ['worktree', 'add', '-b', 'feat', target]);
      const entries = await managedGitWorktrees(wtRoot);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ path: target, kind: 'pr-checkout', branch: 'feat' });
      expect(entries[0].orphanReason).toBeUndefined();
      await entries[0].remove();
      await expect(fs.access(target)).rejects.toBeDefined();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('区分空目录、残留与普通目录', async () => {
    const base = await tempDir('git-managed-kinds-');
    try {
      await fs.mkdir(path.join(base, 'empty'), { recursive: true });
      await fs.mkdir(path.join(base, 'stray'), { recursive: true });
      await fs.writeFile(path.join(base, 'stray', 'note.txt'), 'x', 'utf8');
      await fs.mkdir(path.join(base, 'normal'), { recursive: true });
      await fs.writeFile(path.join(base, 'normal', '.git'), 'gitdir: missing', 'utf8');
      const entries = await managedGitWorktrees(base);
      const byPath = new Map(entries.map((entry) => [path.basename(entry.path), entry]));
      expect(byPath.get('empty')?.kind).toBe('empty');
      expect(byPath.get('stray')?.kind).toBe('stray');
      expect(byPath.get('normal')?.kind).toBe('pr-checkout');
      expect(byPath.get('normal')?.orphanReason).toBeDefined();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('识别任务隔离目录并检查所有者存活', async () => {
    const base = await tempDir('git-managed-isolation-');
    try {
      const live = path.join(base, 'live');
      await fs.mkdir(live, { recursive: true });
      await fs.writeFile(
        path.join(live, '.yuna-isolation-owner.json'),
        JSON.stringify({ pid: process.pid, id: 'live' }),
        'utf8',
      );
      const dead = path.join(base, 'dead');
      await fs.mkdir(dead, { recursive: true });
      await fs.writeFile(
        path.join(dead, '.yuna-isolation-owner.json'),
        JSON.stringify({ pid: 2147483647, id: 'dead' }),
        'utf8',
      );
      const mountOnly = path.join(base, 'mount-only');
      await fs.mkdir(path.join(mountOnly, 'm'), { recursive: true });
      const entries = await managedGitWorktrees(base);
      const byPath = new Map(entries.map((entry) => [path.basename(entry.path), entry]));
      expect(byPath.get('live')?.kind).toBe('task-isolation');
      expect(byPath.get('live')?.orphanReason).toBeUndefined();
      expect(byPath.get('dead')?.orphanReason).toBeDefined();
      expect(byPath.get('mount-only')?.kind).toBe('task-isolation');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('解析 Windows 风格 .git 指向并归一分支', async () => {
    const base = await tempDir('git-managed-win-');
    const parentRoot = await tempDir('git-managed-win-parent-');
    const wt = path.join(base, 'wt');
    const parentRepo = path.join(parentRoot, 'parent');
    const gitDir = path.join(parentRepo, '.git', 'worktrees', 'wt');
    try {
      await fs.mkdir(wt, { recursive: true });
      await fs.mkdir(gitDir, { recursive: true });
      await fs.writeFile(path.join(gitDir, 'HEAD'), 'ref: refs/heads/feat/win\r\n', 'utf8');
      // info git 写入的 gitdir 使用正斜杠，模拟 Windows 路径格式
      const gitDirText = gitDir.split(path.sep).join('/');
      await fs.writeFile(path.join(wt, '.git'), `gitdir: ${gitDirText}\r\n`, 'utf8');
      const entries = await managedGitWorktrees(base);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ path: wt, kind: 'pr-checkout', branch: 'feat/win' });
      expect(entries[0].parentRepo?.replace(/\\/g, '/')).toBe(parentRepo.replace(/\\/g, '/'));
      expect(entries[0].orphanReason).toBeUndefined();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
      await fs.rm(parentRoot, { recursive: true, force: true });
    }
  });

  it('跳过 OVNFS 保留记录目录', async () => {
    const base = await tempDir('git-managed-ovnfs-');
    try {
      await fs.mkdir(path.join(base, '.ovnfs'), { recursive: true });
      await fs.writeFile(path.join(base, '.ovnfs', 'x.json'), '{}', 'utf8');
      const entries = await managedGitWorktrees(base);
      expect(entries).toEqual([]);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('管理目录不存在时返回空列表', async () => {
    const base = await tempDir('git-managed-absent-');
    try {
      await expect(managedGitWorktrees(path.join(base, 'none'))).resolves.toEqual([]);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });
});
