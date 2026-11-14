/**
 * 会话包 RPC 单测
 * 覆盖导出落盘、导入读回、错误收敛与子会话树/生命周期动作。
 */
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { writeSessionFile } from '../sessionJsonlCore';
import { sessionFilePath } from '../sessionStoreCore';
import { createFsSessionPackStorage } from '../sessionPackStorage';
import {
  handleSessionPackRpc,
  type SessionPackRpcDeps,
} from '../../../../nodeServer/server/ideAsync/sessionPackRpc';

/** 构造测试依赖并写入一份真实会话文件 */
async function prepareDeps(): Promise<{ root: string; deps: SessionPackRpcDeps; file: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'session-pack-rpc-'));
  const sessionRoot = path.join(root, 'sessions');
  const file = sessionFilePath({ root: sessionRoot, workspaceKey: 'ws-a', threadId: 't1' });
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId: 't1', workspaceKey: 'ws-a', title: '会话一', createdAt: 1_700_000_000_000 },
    [
      { id: 'e1', kind: 'message', parentId: null, timestamp: 1_700_000_000_001, role: 'user', content: '你好' },
    ],
  );
  return {
    root,
    file,
    deps: {
      storage: createFsSessionPackStorage({ sessionRoot }),
      packsDirectory: path.join(root, 'packs'),
      sessionRoot,
      foreignClaudeRoot: path.join(root, 'claude'),
      foreignCodexRoot: path.join(root, 'codex'),
    },
  };
}

describe('sessionPackRpc 导出与导入', () => {
  it('导出真实会话 entries 并落盘返回路径', async () => {
    const { root, deps } = await prepareDeps();
    const result = await handleSessionPackRpc(
      {
        action: 'export',
        threadId: 't1',
        workspaceKey: 'ws-a',
        title: '会话一',
        createdAt: 1_700_000_000_000,
        fileName: 't1.ypack',
      },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(result.path && path.basename(result.path)).toBe('t1.ypack');
    expect(result.payloadBytes && result.payloadBytes > 0).toBe(true);
    expect(await fs.readFile(result.path ?? '', 'utf8')).toContain('yuna-session-pack');
    await fs.rm(root, { recursive: true, force: true });
  });

  it('导入已落盘的会话包并返回载荷', async () => {
    const { root, deps } = await prepareDeps();
    await handleSessionPackRpc(
      {
        action: 'export',
        threadId: 't1',
        workspaceKey: 'ws-a',
        title: '会话一',
        createdAt: 1_700_000_000_000,
        fileName: 't1.ypack',
      },
      deps,
    );

    const imported = await handleSessionPackRpc({ action: 'import', fileName: 't1.ypack' }, deps);

    expect(imported.ok).toBe(true);
    expect(imported.payload?.session.threadId).toBe('t1');
    expect(imported.payload?.entries).toHaveLength(1);
    expect(imported.filePath && path.basename(imported.filePath)).toBe('t1.ypack');
    await fs.rm(root, { recursive: true, force: true });
  });

  it('导入不存在的包返回错误而非抛出', async () => {
    const { root, deps } = await prepareDeps();
    const result = await handleSessionPackRpc({ action: 'import', fileName: 'missing.ypack' }, deps);

    expect(result.ok).toBe(false);
    expect(result.error).toContain('missing.ypack');
    await fs.rm(root, { recursive: true, force: true });
  });

  it('导出缺少必填会话信息时返回错误', async () => {
    const { root, deps } = await prepareDeps();
    const result = await handleSessionPackRpc(
      { action: 'export', threadId: 't1', workspaceKey: 'ws-a', title: '会话一' },
      deps,
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain('createdAt');
    await fs.rm(root, { recursive: true, force: true });
  });
});

describe('sessionPackRpc 子会话树与生命周期', () => {
  it('构建子会话树并返回深度', async () => {
    const { root, deps } = await prepareDeps();
    const result = await handleSessionPackRpc(
      {
        action: 'subsession-tree',
        records: [
          { threadId: 'root' },
          { threadId: 'child', parentThreadId: 'root' },
        ],
      },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(result.tree?.maxDepth).toBe(1);
    expect(result.tree?.roots).toEqual(['root']);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('归档已删除父会话时保持终态', async () => {
    const { root, deps } = await prepareDeps();
    const result = await handleSessionPackRpc(
      {
        action: 'subsession-lifecycle',
        records: [
          { threadId: 'root' },
          { threadId: 'child', parentThreadId: 'root', status: 'deleted' },
        ],
        parentThreadId: 'child',
        lifecycleAction: 'archive',
      },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(result.tree?.nodes.child.status).toBe('deleted');
    expect(result.affectedThreadIds).toEqual([]);
    await fs.rm(root, { recursive: true, force: true });
  });
});
