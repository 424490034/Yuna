/**
 * 快照文件异步原子写测试：不改 electron-store，直接验证磁盘载荷格式、覆盖写与临时文件清理。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// 隔离 workspaceRpc 对 Electron 主窗口模块的依赖，仅验证快照文件写入
jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: jest.fn(() => '/ws'),
}));

import { persistSnapshotStoreFile, type SnapshotStoreShape } from '../agentSnapshotService';

describe('agentSnapshotService 异步快照文件写入', () => {
  let dir = '';
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-snapshot-store-'));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('写入带版本号的完整快照并可原子覆盖旧内容，无残留临时文件', async () => {
    const file = path.join(dir, 'ide-yuna-agent-snapshots.json');
    const payload = {
      v: 1,
      sessions: {
        t1: [{ relPath: 'a.ts', absPath: '/ws/a.ts', previousContent: 'old', previousExists: true, createdAt: 1 }],
      },
    } as unknown as Record<string, unknown>;
    await persistSnapshotStoreFile(file, payload);
    const raw = await fs.readFile(file, 'utf8');
    expect(raw).toContain('"sessions"');
    expect(raw.split('\n').length).toBeGreaterThan(2);
    const parsed = JSON.parse(raw) as SnapshotStoreShape;
    expect(parsed.v).toBe(1);
    expect(parsed.sessions.t1?.[0]?.previousContent).toBe('old');

    const next = { v: 1, sessions: { t2: [] } };
    await persistSnapshotStoreFile(file, next);
    const parsed2 = JSON.parse(await fs.readFile(file, 'utf8')) as SnapshotStoreShape;
    expect(parsed2.sessions.t2).toEqual([]);
    expect(parsed2.sessions.t1).toBeUndefined();
    const leftovers = (await fs.readdir(dir)).filter((name) => name.includes('.tmp-'));
    expect(leftovers).toEqual([]);
  });
});
