/**
 * 线程删除的焦点切换与文件删除顺序
 *
 * 覆盖：删除当前会话回退同工作区首个、删除非当前会话焦点不变、
 * 无同工作区会话回退 null、重复删除幂等、先切换并落盘再删除会话文件。
 */
import './helpers/messagePortPolyfill';
import './helpers/chatRpcMockEnv';

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { app } from 'electron';
import Store from 'electron-store';

import chatRpc, { clearIdeChatStore, readSnapshot, writeSnapshot } from '../chatRpc';
import { clearWindowRootsForTest } from '../workspaceWindowRoots';
import { sessionFilePath } from '../../../../aiRuntime/ide/session/sessionStoreCore';
import { StoreStorageKey } from '../../../../../consts';

/** chatRpc 调用参数形状（只保留本用例所需字段） */
type ChatProps = Parameters<typeof chatRpc>[0];

/** 会话快照中本用例关心的字段（持久化落盘读取用） */
interface PersistedSnapshotView {
  currentId: string | null;
  currentIdByWin: Record<string, string | null>;
  threads: Array<{ id: string; workspaceRoot?: string | null }>;
}

/** electron-store mock 实例最小形状 */
interface MockStoreInstance {
  store: Map<string, unknown>;
  get: (key: string) => unknown;
}

/** 测试工作区身份键 */
const ROOT = 'folder:d:/repo/delete-order';

/** 已写入的会话文件（用例结束清理，避免污染临时目录） */
const seededFiles: string[] = [];

/** 构造 chatRpc 调用参数 */
function makeChatProps(action: string, args: unknown[], winId = 'win-a'): ChatProps {
  return {
    requestBody: { body: { action, args, yunaWinId: winId } },
  } as unknown as ChatProps;
}

/** 直接构造线程与焦点快照（聚焦删除 handler 的目标语义） */
function seedSnapshot(input: {
  threads: Array<{ id: string; workspaceRoot: string | null }>;
  currentIdByWin?: Record<string, string | null>;
  currentId?: string | null;
}): void {
  const snapshot = readSnapshot();
  const now = Date.now();
  snapshot.threads = input.threads.map((spec) => ({
    id: spec.id,
    title: `会话-${spec.id}`,
    createdAt: now,
    updatedAt: now,
    previewCount: 0,
    hasUserMessages: false,
    workspaceRoot: spec.workspaceRoot,
  }));
  snapshot.currentIdByWin = { ...(input.currentIdByWin ?? {}) };
  snapshot.currentId = input.currentId ?? null;
  // info 写入内存权威快照（后续删除 handler 读取同一引用）
  writeSnapshot(snapshot);
}

/** 删除线程（返回 handler 结果） */
async function deleteThread(threadId: string, winId = 'win-a'): Promise<{ ok?: boolean }> {
  return (await chatRpc(makeChatProps('threads:delete', [threadId], winId))) as unknown as {
    ok?: boolean;
  };
}

/** 会话文件路径（与 sessionStoreContext 同源：userData/yuna-sessions） */
function threadSessionFile(threadId: string, workspaceKey: string): string {
  return sessionFilePath({
    root: path.join(app.getPath('userData'), 'yuna-sessions'),
    workspaceKey,
    threadId,
  });
}

/** 写入线程会话 JSONL 占位文件（供删除断言） */
function seedSessionFile(threadId: string, workspaceKey: string): string {
  const file = threadSessionFile(threadId, workspaceKey);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{"kind":"message","role":"user","content":"占位"}\n');
  seededFiles.push(file);
  return file;
}

/** 读取已落盘的会话快照（需先冲刷防抖窗口） */
function readPersistedSnapshot(): PersistedSnapshotView | null {
  const instances = (Store as unknown as jest.Mock).mock.instances as MockStoreInstance[];
  for (const instance of instances) {
    if (instance.store instanceof Map && instance.store.has(StoreStorageKey.IdeYunaChatStore)) {
      return instance.get(StoreStorageKey.IdeYunaChatStore) as PersistedSnapshotView;
    }
  }
  return null;
}

/** 轮询等待条件成立（删除文件为异步 fire-and-forget） */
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

beforeEach(() => {
  clearIdeChatStore();
  clearWindowRootsForTest();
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

describe('threads:delete 焦点切换与文件删除顺序', () => {
  it('删除当前会话时切换到同工作区首个存活线程', async () => {
    seedSnapshot({
      threads: [
        { id: 't-old', workspaceRoot: ROOT },
        { id: 't-cur', workspaceRoot: ROOT },
      ],
      currentIdByWin: { 'win-a': 't-cur' },
    });
    const file = seedSessionFile('t-cur', ROOT);

    expect(await deleteThread('t-cur')).toMatchObject({ ok: true });

    // info 焦点回退到同工作区首个存活线程，被删线程已移出列表
    expect(readSnapshot().currentIdByWin['win-a']).toBe('t-old');
    expect(readSnapshot().threads.map((thread) => thread.id)).toEqual(['t-old']);
    await until(() => !fs.existsSync(file));
  });

  it('删除非当前会话时焦点保持不变', async () => {
    seedSnapshot({
      threads: [
        { id: 't-old', workspaceRoot: ROOT },
        { id: 't-cur', workspaceRoot: ROOT },
      ],
      currentIdByWin: { 'win-a': 't-cur' },
    });

    expect(await deleteThread('t-old')).toMatchObject({ ok: true });

    expect(readSnapshot().currentIdByWin['win-a']).toBe('t-cur');
    expect(readSnapshot().threads.map((thread) => thread.id)).toEqual(['t-cur']);
  });

  it('无同工作区存活会话时多窗口焦点与全局焦点均回退 null', async () => {
    seedSnapshot({
      threads: [{ id: 't-only', workspaceRoot: ROOT }],
      currentIdByWin: { 'win-a': 't-only', 'win-b': 't-only', 'win-c': 't-other' },
      currentId: 't-only',
    });

    expect(await deleteThread('t-only')).toMatchObject({ ok: true });

    // info 指向被删线程的窗口回退 null，未指向的窗口焦点不受影响
    expect(readSnapshot().currentIdByWin).toEqual({ 'win-a': null, 'win-b': null, 'win-c': 't-other' });
    expect(readSnapshot().currentId).toBeNull();
  });

  it('重复删除同一会话保持幂等', async () => {
    seedSnapshot({
      threads: [{ id: 't-only', workspaceRoot: ROOT }],
      currentIdByWin: { 'win-a': 't-only' },
      currentId: 't-only',
    });
    const file = seedSessionFile('t-only', ROOT);

    expect(await deleteThread('t-only')).toMatchObject({ ok: true });
    await until(() => !fs.existsSync(file));
    // info 第二次删除：线程与文件均缺失，仍返回成功
    expect(await deleteThread('t-only')).toMatchObject({ ok: true });
    expect(readSnapshot().currentIdByWin['win-a']).toBeNull();
    expect(readSnapshot().threads).toHaveLength(0);
  });

  it('先切换焦点并落盘，再删除会话文件', async () => {
    seedSnapshot({
      threads: [
        { id: 't-old', workspaceRoot: ROOT },
        { id: 't-cur', workspaceRoot: ROOT },
      ],
      currentIdByWin: { 'win-a': 't-cur' },
      currentId: 't-cur',
    });
    const file = seedSessionFile('t-cur', ROOT);

    /** 删除调用发生时的焦点观测 */
    const observed: Array<{
      focusInMemory: string | null;
      focusPersisted: string | null;
      threadStillResolvable: boolean;
    }> = [];
    jest.spyOn(fsp, 'rm').mockImplementation(async (target) => {
      if (String(target).includes('t-cur')) {
        const snapshot = readSnapshot();
        observed.push({
          focusInMemory: snapshot.currentIdByWin['win-a'] ?? null,
          focusPersisted: readPersistedSnapshot()?.currentIdByWin['win-a'] ?? null,
          threadStillResolvable: snapshot.threads.some((thread) => thread.id === 't-cur'),
        });
      }
    });

    expect(await deleteThread('t-cur')).toMatchObject({ ok: true });

    // info 删除时刻：内存与落盘焦点均已指向回退线程，会话文件未被 mock 真正删除
    expect(observed).toEqual([
      { focusInMemory: 't-old', focusPersisted: 't-old', threadStillResolvable: true },
    ]);
    expect(fs.existsSync(file)).toBe(true);
  });
});
