/**
 * 会话变更跨窗口广播：写入口（新建/重命名/置顶/模型覆盖/删除）必须广播变更原因与线程 id。
 *
 * 背景回归：会话列表有两套数据源（当前工作区主列表 + agent 侧栏分组列表），
 * 过去写操作只在发起窗口本地 refreshThreads，其它视图停留旧行，
 * 表现为「删除后列表不消失，重开窗口才生效」。
 */

import './helpers/messagePortPolyfill';
import './helpers/chatRpcMockEnv';

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import chatRpc, { clearIdeChatStore } from '../chatRpc';
import { clearWindowRootsForTest, registerWindowRoot } from '../workspaceWindowRoots';
import { broadcastToYunaWindows } from '../../../../routerWin/ide/yunaAppWindow';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 入参（与 HTTP 请求信封同构） */
function makeChatProps(action: string, args: unknown[], winId = ''): ChatProps {
  return {
    requestBody: { body: { action, args, ...(winId ? { yunaWinId: winId } : {}) } },
  } as unknown as ChatProps;
}

/** 会话变更广播载荷 */
type ThreadsChangedPayload = {
  reason?: string;
  threadId?: string;
  workspaceRoot?: string | null;
  sourceWinId?: string;
};

/** 取最近一次会话变更广播载荷 */
function lastThreadsChanged(): ThreadsChangedPayload | undefined {
  const calls = (broadcastToYunaWindows as jest.Mock).mock.calls.filter(
    (call) => call[0] === 'yuna-shell:threadsChanged',
  );
  return calls.at(-1)?.[1] as ThreadsChangedPayload | undefined;
}

/** 测试窗口 id */
const WIN_ID = 'win-threads-broadcast';

/** 测试工作区根 */
let root = '';

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'threads-broadcast-'));
});

beforeEach(() => {
  clearIdeChatStore();
  clearWindowRootsForTest();
  registerWindowRoot(WIN_ID, root);
  (broadcastToYunaWindows as jest.Mock).mockClear();
});

afterAll(async () => {
  clearIdeChatStore();
  await fs.rm(root, { recursive: true, force: true });
});

describe('会话变更跨窗口广播', () => {
  it('新建 / 重命名 / 置顶 / 模型覆盖 / 删除均广播原因与线程 id', async () => {
    const created = (await chatRpc(
      makeChatProps('threads:create', [], WIN_ID),
    )) as unknown as { id: string };
    expect(lastThreadsChanged()).toMatchObject({
      reason: 'created',
      threadId: created.id,
      sourceWinId: WIN_ID,
    });

    await chatRpc(makeChatProps('threads:rename', [created.id, '新标题'], WIN_ID));
    expect(lastThreadsChanged()).toMatchObject({
      reason: 'renamed',
      threadId: created.id,
      sourceWinId: WIN_ID,
    });

    await chatRpc(makeChatProps('threads:setPinned', [created.id, true], WIN_ID));
    expect(lastThreadsChanged()).toMatchObject({
      reason: 'pinned',
      threadId: created.id,
    });

    await chatRpc(makeChatProps('threads:setModelId', [created.id, 'model-x'], WIN_ID));
    expect(lastThreadsChanged()).toMatchObject({
      reason: 'model',
      threadId: created.id,
    });

    await chatRpc(makeChatProps('threads:delete', [created.id], WIN_ID));
    expect(lastThreadsChanged()).toMatchObject({
      reason: 'deleted',
      threadId: created.id,
      sourceWinId: WIN_ID,
    });
  });

  it('写失败（线程不存在）不广播', async () => {
    (broadcastToYunaWindows as jest.Mock).mockClear();
    await chatRpc(makeChatProps('threads:rename', ['thread-missing', '标题'], WIN_ID));
    expect(lastThreadsChanged()).toBeUndefined();
  });
});
