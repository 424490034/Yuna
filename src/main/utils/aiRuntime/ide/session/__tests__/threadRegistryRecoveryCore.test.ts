/**
 * threadRegistryRecoveryCore 测试：磁盘 JSONL 扫描映射为线程摘要，跳过已登记 id。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectRecoveredThreads } from '../threadRegistryRecoveryCore';

/** 写入一个会话 JSONL（header + 一条消息行） */
function writeSessionFile(root: string, workspaceKey: string, threadId: string, title: string): void {
  const dir = path.join(root, workspaceKey);
  fs.mkdirSync(dir, { recursive: true });
  const header = `${JSON.stringify({
    v: 2,
    threadId,
    workspaceKey,
    createdAt: 1000,
    title,
  })}\n`;
  fs.writeFileSync(
    path.join(dir, `${threadId}.jsonl`),
    `${header}${JSON.stringify({ id: 'e1', kind: 'message', role: 'user', timestamp: 1001, content: 'hi' })}\n`,
    'utf-8',
  );
}

describe('collectRecoveredThreads', () => {
  it('扫描磁盘会话并产出未登记线程摘要', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recovery-core-'));
    writeSessionFile(root, 'untitled', 'thread-a', '会话甲');
    writeSessionFile(root, 'D--ws', 'thread-b', '会话乙');

    const recovered = await collectRecoveredThreads(root, new Set());
    expect(recovered.map((item) => item.id).sort()).toEqual(['thread-a', 'thread-b']);
    const byId = new Map(recovered.map((item) => [item.id, item]));
    expect(byId.get('thread-a')?.title).toBe('会话甲');
    // info 工作区键按 header 原文回填：untitled 桶 header 写 untitled → 归空；普通桶保留
    expect(byId.get('thread-a')?.workspaceKey).toBe('');
    expect(byId.get('thread-b')?.workspaceKey).toBe('D--ws');
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('已登记线程被跳过', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recovery-core-'));
    writeSessionFile(root, 'untitled', 'thread-a', '会话甲');
    writeSessionFile(root, 'untitled', 'thread-b', '会话乙');
    const recovered = await collectRecoveredThreads(root, new Set(['thread-a']));
    expect(recovered.map((item) => item.id)).toEqual(['thread-b']);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('目录缺失时返回空列表', async () => {
    const recovered = await collectRecoveredThreads(path.join(os.tmpdir(), 'no-such-root-x'), new Set());
    expect(recovered).toEqual([]);
  });
});
