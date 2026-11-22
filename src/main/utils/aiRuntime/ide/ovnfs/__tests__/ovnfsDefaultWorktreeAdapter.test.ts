/**
 * 默认工作树适配器接入新后端测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gitIn } from '../../worktree/__tests__/helpers/gitTestHelper';
import {
  cleanupOvnfsTaskWorkspace,
  prepareOvnfsTaskWorkspace,
} from '../ovnfsTaskWorkspaceCore';

/** 创建真实临时目录 */
async function tempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** 初始化带初始提交的仓库 */
async function initRepo(dir: string): Promise<void> {
  gitIn(dir, ['init', '-b', 'main']);
  gitIn(dir, ['config', 'core.autocrlf', 'false']);
  gitIn(dir, ['config', 'user.name', 'Fixture']);
  gitIn(dir, ['config', 'user.email', 'fixture@example.com']);
  await fs.writeFile(path.join(dir, 'seed.txt'), 'seed', 'utf8');
  gitIn(dir, ['add', '-A']);
  gitIn(dir, ['commit', '-m', 'init']);
}

describe('默认工作树适配器', () => {
  it('通过新后端创建真实分支工作树并清理', async () => {
    const base = await tempDir('ovnfs-default-adapter-');
    const repo = path.join(base, 'repo');
    try {
      await fs.mkdir(repo, { recursive: true });
      await initRepo(repo);
      const prepared = await prepareOvnfsTaskWorkspace({ taskId: 'adapter', mainRoot: repo });
      expect(prepared.ok).toBe(true);
      if (!prepared.ok) return;
      expect(prepared.backend).toBe('worktree');
      expect(prepared.handle.worktreeDir).toBeDefined();
      const dir = prepared.handle.worktreeDir as string;
      expect(gitIn(dir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toMatch(/^yuna\/adapter-/);
      const cleanup = await cleanupOvnfsTaskWorkspace({ handle: prepared.handle, success: true });
      expect(cleanup.ok).toBe(true);
      expect(cleanup.worktreeCleaned).toBe(true);
      await expect(fs.access(dir)).rejects.toBeDefined();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });
});
