// info 会话置顶接线测试：置顶持久化后列表置顶优先，删除会话清除置顶
import './helpers/messagePortPolyfill';
// info mock 依赖装配（须先于 chatRpc 引入）
import './helpers/chatRpcMockEnv';

import chatRpc, { clearIdeChatStore } from '../chatRpc';
import {
  loadPinnedSessionIds,
  resetSessionPinPersistenceForTest,
} from '../../../../aiRuntime/ide/chat/sessionPinPersistence';
import { clearMockWindowKinds } from './helpers/chatRpcMockEnv';

// info chatRpc 调用的最小请求形状
type ChatProps = Parameters<typeof chatRpc>[0];

// info 构造 chatRpc 请求体
function makeChatProps(action: string, args: unknown[], winId: string): ChatProps {
  return {
    requestBody: { body: { action, args, yunaWinId: winId } },
  } as unknown as ChatProps;
}

/** 只读列表行形状 */
type SidebarRow = { id: string; pinned?: boolean };

describe('会话置顶接线', () => {
  beforeEach(() => {
    clearIdeChatStore();
    clearMockWindowKinds();
    resetSessionPinPersistenceForTest();
  });

  it('置顶会话排到列表首位并标记 pinned，取消后恢复原有顺序', async () => {
    const first = (await chatRpc(
      makeChatProps('threads:createScoped', ['D:/yuna-ai/pin'], 'win-main'),
    )) as unknown as { id: string };
    const second = (await chatRpc(
      makeChatProps('threads:createScoped', ['D:/yuna-ai/pin'], 'win-main'),
    )) as unknown as { id: string };

    // info 新建线程按创建顺序倒序，未置顶时第二条在前
    const initial = (await chatRpc(
      makeChatProps('threads:listLightScoped', ['D:/yuna-ai/pin'], 'win-main'),
    )) as unknown as { threads: SidebarRow[] };
    expect(initial.threads.map((row) => row.id)).toEqual([second.id, first.id]);

    const pinned = (await chatRpc(
      makeChatProps('threads:setPinned', [first.id, true], 'win-main'),
    )) as unknown as { ok?: boolean; pinned?: boolean };
    expect(pinned).toMatchObject({ ok: true, pinned: true });
    expect(loadPinnedSessionIds()).toEqual([first.id]);

    const sorted = (await chatRpc(
      makeChatProps('threads:listLightScoped', ['D:/yuna-ai/pin'], 'win-main'),
    )) as unknown as { threads: SidebarRow[] };
    expect(sorted.threads.map((row) => row.id)).toEqual([first.id, second.id]);
    expect(sorted.threads[0]?.pinned).toBe(true);
    expect(sorted.threads[1]?.pinned).toBe(false);

    const detail = (await chatRpc(
      makeChatProps('threads:listDetailsScoped', ['D:/yuna-ai/pin', []], 'win-main'),
    )) as unknown as { threads: SidebarRow[] };
    expect(detail.threads.map((row) => row.id)).toEqual([first.id, second.id]);
    expect(detail.threads[0]?.pinned).toBe(true);

    await chatRpc(makeChatProps('threads:setPinned', [first.id, false], 'win-main'));
    const unpinned = (await chatRpc(
      makeChatProps('threads:listLightScoped', ['D:/yuna-ai/pin'], 'win-main'),
    )) as unknown as { threads: SidebarRow[] };
    expect(unpinned.threads.map((row) => row.id)).toEqual([second.id, first.id]);
    expect(unpinned.threads.some((row) => row.pinned)).toBe(false);
  });

  it('删除会话同时清除其置顶记录', async () => {
    const created = (await chatRpc(
      makeChatProps('threads:createScoped', ['D:/yuna-ai/pin'], 'win-main'),
    )) as unknown as { id: string };
    await chatRpc(makeChatProps('threads:setPinned', [created.id, true], 'win-main'));
    expect(loadPinnedSessionIds()).toEqual([created.id]);

    await chatRpc(makeChatProps('threads:delete', [created.id], 'win-main'));
    expect(loadPinnedSessionIds()).toEqual([]);
  });
});
