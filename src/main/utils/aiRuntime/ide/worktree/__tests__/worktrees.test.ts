/**
 * 工作树后端选择测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInProcessOvnfsClient } from '../../ovnfs/checkouts';
import type { SessionWorktree } from '../backend';
import { selectCreationBackend, worktreeBackend } from '../worktrees';

/** 创建真实临时目录 */
async function tempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** 构造已知工作树 */
function session(ovnfs?: SessionWorktree['ovnfs']): SessionWorktree {
  return {
    path: path.join('tmp', 'wt'),
    branch: 'feat',
    sourceCwd: path.join('tmp', 'repo'),
    baseCommit: 'abc',
    keptChanges: false,
    ...(ovnfs ? { ovnfs } : {}),
  };
}

describe('selectCreationBackend', () => {
  it('无 OVNFS 能力时选择 git 后端', () => {
    expect(selectCreationBackend().kind).toBe('git');
  });

  it('提供 OVNFS 能力时选择 OVNFS 后端', async () => {
    const base = await tempDir('worktrees-select-');
    try {
      const selection = selectCreationBackend({
        ovnfs: {
          client: createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') }),
          recordsDir: path.join(base, 'records'),
        },
      });
      expect(selection.kind).toBe('ovnfs');
      await expect(selection.backend.managed()).resolves.toEqual([]);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });
});

describe('worktreeBackend', () => {
  it('普通工作树回到 git 后端', async () => {
    const backend = worktreeBackend(session());
    await expect(backend.managed()).resolves.toEqual([]);
  });

  it('OVNFS 工作树缺少能力时明确拒绝', () => {
    expect(() =>
      worktreeBackend(session({ command: 'in-process', checkout: 'x', created: 'now' })),
    ).toThrow('缺少 OVNFS 后端能力');
  });

  it('OVNFS 工作树使用 OVNFS 后端', async () => {
    const base = await tempDir('worktrees-ovnfs-');
    try {
      const backend = worktreeBackend(session({ command: 'in-process', checkout: 'x', created: 'now' }), {
        ovnfs: {
          client: createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') }),
          recordsDir: path.join(base, 'records'),
        },
      });
      await expect(backend.managed()).resolves.toEqual([]);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });
});
