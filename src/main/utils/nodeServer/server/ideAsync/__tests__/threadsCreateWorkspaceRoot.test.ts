// info threads:create 工作区根测试：终端传入 cwd 时以 cwd 建会（不改全局工作区）
import './helpers/messagePortPolyfill';
// info mock 依赖装配（须先于 chatRpc 引入）
import './helpers/chatRpcMockEnv';

import chatRpc, { clearIdeChatStore, readSnapshot } from '../chatRpc';
import {
  clearWindowRootsForTest,
  readIdeIdentityForWindow,
  registerWindowRoot,
} from '../workspaceWindowRoots';

// info chatRpc 调用的最小请求形状
type ChatProps = Parameters<typeof chatRpc>[0];

// info 构造 chatRpc 请求体
function makeChatProps(action: string, args: unknown[], winId: string): ChatProps {
  return {
    requestBody: { body: { action, args, yunaWinId: winId } },
  } as unknown as ChatProps;
}

// info 读取新建线程
function findThread(threadId: string): { workspaceRoot?: string | null } | undefined {
  return readSnapshot().threads.find((thread) => thread.id === threadId);
}

describe('threads:create 工作区根', () => {
  beforeEach(() => {
    clearIdeChatStore();
    clearWindowRootsForTest();
  });

  it('携带 cwd 时登记窗口根并写入线程 workspaceRoot', async () => {
    const created = (await chatRpc(
      makeChatProps('threads:create', ['D:/repo/terminal'], 'win-term'),
    )) as unknown as { id: string };

    // info 窗口身份解析为 cwd，线程根与之一致
    expect(readIdeIdentityForWindow('win-term')).toBe('folder:d:/repo/terminal');
    expect(findThread(created.id)?.workspaceRoot).toBe('folder:d:/repo/terminal');
  });

  it('未携带 cwd 时回退窗口登记种子', async () => {
    registerWindowRoot('win-seed', 'D:/repo/ide');
    const created = (await chatRpc(
      makeChatProps('threads:create', [], 'win-seed'),
    )) as unknown as { id: string };

    expect(findThread(created.id)?.workspaceRoot).toBe('folder:d:/repo/ide');
  });
});
