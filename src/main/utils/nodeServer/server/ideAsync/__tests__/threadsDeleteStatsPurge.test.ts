/**
 * @jest-environment node
 */
/**
 * 会话删除统计清理集成：真实 threads:delete → 会话文件删除 → 事件清理/rollup 重建。
 *
 * 覆盖：删除成功后统计不残留；会话文件删除失败时保留统计。
 */
import './helpers/messagePortPolyfill';
import './helpers/chatRpcStatsMockEnv';

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { app } from 'electron';

import chatRpc, { clearIdeChatStore, readSnapshot, writeSnapshot } from '../chatRpc';
import { sessionFilePath } from '../../../../aiRuntime/ide/session/sessionStoreCore';
import {
  clearIdeUsageStore,
  flushIdeUsageStore,
  overrideUsageSettingReaderForTest,
  readIdeUsageEvents,
  recordUsageEvent,
} from '../../../../aiRuntime/ide/chat/usageStatsService';
import { disposeUsageStatsPush } from '../../../../aiRuntime/ide/stats/usageStatsPush';

/** chatRpc 调用参数形状 */
type ChatProps = Parameters<typeof chatRpc>[0];

/** 测试工作区身份键 */
const ROOT = 'folder:d:/repo/stats-purge';

/** 已写入的会话文件（用例结束清理） */
const seededFiles: string[] = [];

/** 构造 chatRpc 调用参数 */
function makeChatProps(action: string, args: unknown[], winId = 'win-a'): ChatProps {
  return {
    requestBody: { body: { action, args, yunaWinId: winId } },
  } as unknown as ChatProps;
}

/** 直接构造线程与焦点快照 */
function seedSnapshot(threads: Array<{ id: string; workspaceRoot: string | null }>): void {
  const snapshot = readSnapshot();
  const now = Date.now();
  snapshot.threads = threads.map((spec) => ({
    id: spec.id,
    title: `会话-${spec.id}`,
    createdAt: now,
    updatedAt: now,
    previewCount: 0,
    hasUserMessages: false,
    workspaceRoot: spec.workspaceRoot,
  }));
  snapshot.currentIdByWin = { 'win-a': threads[0]?.id ?? null };
  snapshot.currentId = threads[0]?.id ?? null;
  writeSnapshot(snapshot);
}

/** 会话文件路径 */
function threadSessionFile(threadId: string, workspaceKey: string): string {
  return sessionFilePath({
    root: path.join(app.getPath('userData'), 'yuna-sessions'),
    workspaceKey,
    threadId,
  });
}

/** 写入会话 JSONL 文件 */
function seedSessionFile(threadId: string, workspaceKey: string): string {
  const file = threadSessionFile(threadId, workspaceKey);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{"kind":"message","role":"user","content":"占位"}\n');
  seededFiles.push(file);
  return file;
}

/** 删除线程 */
async function deleteThread(threadId: string): Promise<{ ok?: boolean }> {
  return (await chatRpc(makeChatProps('threads:delete', [threadId]))) as unknown as {
    ok?: boolean;
  };
}

/** 轮询等待条件成立 */
async function until(cond: () => boolean, timeoutMs = 10000): Promise<void> {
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

beforeEach(() => {
  clearIdeChatStore();
  clearIdeUsageStore();
  overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: '' }));
});

afterEach(() => {
  for (const file of seededFiles) {
    try {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    } catch {
      // info 临时文件清理失败不影响断言结果
    }
  }
  seededFiles.length = 0;
  jest.restoreAllMocks();
});

afterAll(() => {
  overrideUsageSettingReaderForTest(null);
  clearIdeUsageStore();
  disposeUsageStatsPush();
});

describe('threads:delete 统计清理接线', () => {
  it('会话文件删除成功后清理该线程全部统计事件', async () => {
    seedSnapshot([
      { id: 't-del', workspaceRoot: ROOT },
      { id: 't-keep', workspaceRoot: ROOT },
    ]);
    const file = seedSessionFile('t-del', ROOT);
    const at = Date.now();
    recordUsageEvent({ at, threadId: 't-del', modelId: 'm', input: 10, output: 2 });
    recordUsageEvent({ at, threadId: 't-del', purpose: 'subagent', modelId: 'm', input: 5 });
    recordUsageEvent({ at, threadId: 't-del', purpose: 'subagent', background: true, modelId: 'm', input: 3 });
    recordUsageEvent({ at, threadId: 't-keep', modelId: 'm', input: 7, output: 1 });
    flushIdeUsageStore();

    expect(await deleteThread('t-del')).toMatchObject({ ok: true });

    await until(() => !fs.existsSync(file));
    await until(() => readIdeUsageEvents().every((event) => event.threadId !== 't-del'));
    const events = readIdeUsageEvents();
    expect(events.map((event) => event.threadId)).toEqual(['t-keep']);
  });

  it('会话文件删除失败时保留统计事件', async () => {
    seedSnapshot([{ id: 't-fail', workspaceRoot: ROOT }]);
    const file = seedSessionFile('t-fail', ROOT);
    const at = Date.now();
    recordUsageEvent({ at, threadId: 't-fail', modelId: 'm', input: 11, output: 4 });
    flushIdeUsageStore();

    const originalRm = fsp.rm.bind(fsp);
    jest.spyOn(fsp, 'rm').mockImplementation(async (target, options) => {
      if (String(target).includes('t-fail')) {
        throw new Error('删除失败');
      }
      await originalRm(target, options);
      return undefined;
    });

    expect(await deleteThread('t-fail')).toMatchObject({ ok: true });
    await until(() => !readSnapshot().threads.some((thread) => thread.id === 't-fail'));
    // info 文件删除失败：统计清理不触发，事件仍在
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(readIdeUsageEvents().some((event) => event.threadId === 't-fail')).toBe(true);
    expect(fs.existsSync(file)).toBe(true);
  });
});
