/**
 * @jest-environment node
 */
/**
 * 会话归档租约测试 — 独占获取、快速失败、并发归档互斥与 header 校验
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { packSessionArchive } from '../sessionPackArchiveCore';
import { isSessionClaimed, readSessionHeaderId, tryClaimSession } from '../sessionClaimCore';
import { writeSessionFile } from '../sessionJsonlCore';
import { sessionFilePath } from '../sessionStoreCore';
import { SessionPackError } from '../sessionPackTypes';

/** 创建临时根目录 */
async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-session-claim-'));
}

/** 写入真实会话文件并返回路径 */
async function writeSession(root: string, threadId: string): Promise<string> {
  const file = sessionFilePath({ root, workspaceKey: 'ws-a', threadId });
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId, workspaceKey: 'ws-a', title: '归档会话', createdAt: 1_700_000_000_000 },
    [{ id: 'e1', kind: 'message', parentId: null, timestamp: 1, role: 'user', content: '内容' }],
  );
  return file;
}

describe('tryClaimSession', () => {
  it('同一会话只允许一方持有，释放后可重新获取', async () => {
    const root = await makeTempRoot();
    const file = await writeSession(root, 't1');
    const lockDir = path.join(root, 'leases');
    expect(await readSessionHeaderId(file)).toBe('t1');

    const first = tryClaimSession({ sessionId: 't1', sessionPath: file, lockDir });
    expect(first).not.toBeNull();
    expect(isSessionClaimed({ sessionId: 't1', sessionPath: file, lockDir })).toBe(true);

    const second = tryClaimSession({ sessionId: 't1', sessionPath: file, lockDir });
    expect(second).toBeNull();

    first?.release();
    expect(isSessionClaimed({ sessionId: 't1', sessionPath: file, lockDir })).toBe(false);

    const third = tryClaimSession({ sessionId: 't1', sessionPath: file, lockDir });
    expect(third).not.toBeNull();
    third?.release();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('header 会话 id 与请求不一致时拒绝', async () => {
    const root = await makeTempRoot();
    const file = await writeSession(root, 't1');
    const claim = tryClaimSession({
      sessionId: 'other',
      sessionPath: file,
      lockDir: path.join(root, 'leases'),
    });
    expect(claim).toBeNull();
    await fs.rm(root, { recursive: true, force: true });
  });
});

describe('并发归档互斥', () => {
  it('同一会话并发打包只允许一方成功，失败方快速返回 SESSION_CLAIMED', async () => {
    const root = await makeTempRoot();
    const file = await writeSession(root, 't-concurrent');
    const leaseDir = path.join(root, 'leases');
    // info 两个打包在同一 tick 启动：第一个同步取租约，第二个立即被拒
    const settled = await Promise.allSettled([
      packSessionArchive({
        sessionFile: file,
        archiveFile: path.join(root, 'a.tar'),
        leaseDir,
      }),
      packSessionArchive({
        sessionFile: file,
        archiveFile: path.join(root, 'b.tar'),
        leaseDir,
      }),
    ]);
    const fulfilled = settled.filter((item) => item.status === 'fulfilled');
    const rejected = settled.filter((item) => item.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const reason = rejected[0].status === 'rejected' ? rejected[0].reason : undefined;
    expect(reason).toBeInstanceOf(SessionPackError);
    expect((reason as SessionPackError).code).toBe('SESSION_CLAIMED');
    await fs.rm(root, { recursive: true, force: true });
  });
});
