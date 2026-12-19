/**
 * ACP /session delete 线程重置：清空内容并保留懒后继（不产生空壳会话）
 *
 * 覆盖：有内容时删除会话数据并重置线程、空线程重复删除幂等、
 * 空线程不创建 JSONL（有内容才落盘）、绑定同步清理。
 */
import './helpers/messagePortPolyfill';
import './helpers/chatRpcMockEnv';

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { app } from 'electron';

import {
  clearIdeChatStore,
  persistIdeAcpUsage,
  readIdeAcpUsage,
  readSnapshot,
  resetIdeAcpThreadAfterDelete,
  writeSnapshot,
} from '../chatRpc';
import { clearWindowRootsForTest } from '../workspaceWindowRoots';
import { sessionFilePath } from '../../../../aiRuntime/ide/session/sessionStoreCore';
import { CodeCli } from '../../../../../../shared/types/codeCli';

/** 测试工作区身份键 */
const ROOT = 'folder:d:/repo/acp-delete';

/** 已写入的会话文件（用例结束清理） */
const seededFiles: string[] = [];

/** 会话文件路径（与 sessionStoreContext 同口径） */
function threadSessionFile(threadId: string): string {
  return sessionFilePath({
    root: path.join(app.getPath('userData'), 'yuna-sessions'),
    workspaceKey: ROOT,
    threadId,
  });
}

/** 写入线程会话 JSONL 占位文件 */
function seedSessionFile(threadId: string): string {
  const file = threadSessionFile(threadId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{"kind":"message","role":"user","content":"占位"}\n');
  seededFiles.push(file);
  return file;
}

/** 轮询等待条件成立（文件删除为异步 fire-and-forget） */
async function until(cond: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (cond()) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error('等待超时');
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** 播种一个带内容的 ACP 线程（消息 + 绑定 + 会话文件） */
function seedAcpThread(threadId: string, withContent = true, writeFile = true): string {
  const snapshot = readSnapshot();
  const now = Date.now();
  snapshot.threads = snapshot.threads.filter((thread) => thread.id !== threadId);
  snapshot.threads.unshift({
    id: threadId,
    title: '旧会话标题',
    createdAt: now,
    updatedAt: now,
    previewCount: 2,
    hasUserMessages: withContent,
    workspaceRoot: ROOT,
    tokenUsage: { inputTokens: 10, outputTokens: 20 },
  });
  if (withContent) {
    snapshot.messages[threadId] = [
      { id: 'u1', role: 'user', content: '你好' },
      { id: 'a1', role: 'assistant', content: '收到' },
    ];
    snapshot.codeCliAcpBindings[threadId] = {
      threadId,
      cliId: CodeCli.CLAUDE_CODE,
      acpSessionId: 'sid-1',
      model: null,
      mode: null,
      gen: 0,
      cwd: ROOT,
    };
    snapshot.codeCliAcpUsage[threadId] = {
      inputTokens: 10,
      outputTokens: 20,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costAmount: 0.1,
      costCurrency: 'USD',
      updatedAt: now,
    };
  }
  writeSnapshot(snapshot);
  return writeFile ? seedSessionFile(threadId) : threadSessionFile(threadId);
}

beforeEach(() => {
  clearIdeChatStore();
  clearWindowRootsForTest();
});

afterEach(async () => {
  for (const file of seededFiles) {
    try {
      await fsp.rm(file, { force: true });
    } catch {
      // info 临时文件清理失败不影响断言结果
    }
  }
  seededFiles.length = 0;
});

describe('resetIdeAcpThreadAfterDelete', () => {
  it('删除有内容的会话：清空消息/绑定/用量，标题重置且保留线程', async () => {
    const file = seedAcpThread('t1', true);

    expect(fs.existsSync(file)).toBe(true);
    expect(await resetIdeAcpThreadAfterDelete('t1')).toEqual({ deleted: true });
    expect(fs.existsSync(file)).toBe(false);

    const snapshot = readSnapshot();
    const thread = snapshot.threads.find((item) => item.id === 't1');
    expect(thread).toBeDefined();
    expect(thread?.hasUserMessages).toBe(false);
    expect(thread?.previewCount).toBe(0);
    expect(thread?.title).not.toBe('旧会话标题');
    expect(thread?.tokenUsage).toBeUndefined();
    expect(snapshot.messages['t1']).toBeUndefined();
    expect(snapshot.codeCliAcpBindings['t1']).toBeUndefined();
    expect(snapshot.codeCliAcpUsage['t1']).toBeUndefined();
    await until(() => !fs.existsSync(file));
  });

  it('ACP 用量快照可落盘回读，并在删除会话时清理', async () => {
    seedAcpThread('t4', true);
    persistIdeAcpUsage('t4', {
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: 5,
      cacheWriteTokens: 0,
      costAmount: 0.3,
      costCurrency: 'USD',
      updatedAt: Date.now(),
    });
    expect(readIdeAcpUsage('t4')).toMatchObject({ inputTokens: 100, costAmount: 0.3 });
    await resetIdeAcpThreadAfterDelete('t4');
    expect(readIdeAcpUsage('t4')).toBeNull();
  });

  it('重复删除同一会话幂等，不产生新线程', async () => {
    seedAcpThread('t2', true);
    expect(await resetIdeAcpThreadAfterDelete('t2')).toEqual({ deleted: true });
    expect(await resetIdeAcpThreadAfterDelete('t2')).toEqual({ deleted: false });
    expect(readSnapshot().threads.filter((thread) => thread.id === 't2')).toHaveLength(1);
  });

  it('空线程不创建 JSONL（有内容才落盘）', async () => {
    const file = seedAcpThread('t3', true, false);
    await resetIdeAcpThreadAfterDelete('t3');
    // info 重置为懒后继后不写空文件
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fs.existsSync(file)).toBe(false);
  });
});
