/**
 * OVNFS 工作树后端测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInProcessOvnfsClient } from '../../ovnfs/checkouts';
import { readOvnfsRecords } from '../ovnfsRecords';
import { createOvnfsWorktreeBackend } from '../ovnfsBackend';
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

describe('createOvnfsWorktreeBackend', () => {
  it('创建检出并写入记录、可检查与列出', async () => {
    const base = await tempDir('ovnfs-backend-');
    const repo = path.join(base, 'repo');
    const checkoutBase = path.join(base, 'checkouts');
    const recordsDir = path.join(base, 'records');
    const backend = createOvnfsWorktreeBackend({
      client: createInProcessOvnfsClient({ baseDir: checkoutBase }),
      recordsDir,
      checkoutBaseDir: checkoutBase,
    });
    try {
      await initRepo(repo);
      const created = await backend.create({
        branch: 'wt/a',
        sourceCwd: repo,
        baseCommit: gitIn(repo, ['rev-parse', 'HEAD']).trim(),
        keptChanges: false,
      });
      expect(created.ovnfs?.checkout).toBeDefined();
      expect(gitIn(created.path, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('wt/a');
      const records = await readOvnfsRecords({ recordsDir });
      expect(records).toHaveLength(1);
      expect(records[0].removed).toBe(false);
      const inspection = await backend.inspect(created);
      expect(inspection.checkoutPresent).toBe(true);
      const managed = await backend.managed();
      expect(managed.map((entry) => entry.kind)).toEqual(['ovnfs']);
      const locations = await backend.locations(repo);
      expect(locations[0]).toMatchObject({ root: created.path, removed: false });
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('keepChanges 保留源工作区改动', async () => {
    const base = await tempDir('ovnfs-backend-keep-');
    const repo = path.join(base, 'repo');
    const backend = createOvnfsWorktreeBackend({
      client: createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') }),
      recordsDir: path.join(base, 'records'),
    });
    try {
      await initRepo(repo);
      await fs.writeFile(path.join(repo, 'a.txt'), 'changed', 'utf8');
      const created = await backend.create({
        branch: 'wt/keep',
        sourceCwd: repo,
        baseCommit: '',
        keptChanges: true,
      });
      expect(await fs.readFile(path.join(created.path, 'a.txt'), 'utf8')).toBe('changed');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('有提交的分支在移除前推回来源仓库', async () => {
    const base = await tempDir('ovnfs-backend-remove-');
    const repo = path.join(base, 'repo');
    const backend = createOvnfsWorktreeBackend({
      client: createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') }),
      recordsDir: path.join(base, 'records'),
      command: 'in-process',
    });
    try {
      await initRepo(repo);
      const created = await backend.create({
        branch: 'wt/moved',
        sourceCwd: repo,
        baseCommit: gitIn(repo, ['rev-parse', 'HEAD']).trim(),
        keptChanges: false,
      });
      await fs.writeFile(path.join(created.path, 'a.txt'), 'moved', 'utf8');
      gitIn(created.path, ['config', 'user.name', 'Fixture']);
      gitIn(created.path, ['config', 'user.email', 'fixture@example.com']);
      gitIn(created.path, ['add', '-A']);
      gitIn(created.path, ['commit', '-m', 'moved']);
      await backend.remove(created, true);
      await expect(fs.access(created.path)).rejects.toBeDefined();
      expect(gitIn(repo, ['rev-parse', '--verify', 'refs/heads/wt/moved']).trim()).toBeTruthy();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });
});
