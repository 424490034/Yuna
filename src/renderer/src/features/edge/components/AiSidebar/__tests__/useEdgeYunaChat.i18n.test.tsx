// info Edge 侧栏 i18n 集成测试：使用真实 yuna 流式控制，验证失败提示走翻译而非原始 key
import { act, renderHook } from '@testing-library/react';

/*
 * 发送/流式/订阅取真实实现；线程 hook 因 import.meta.env 使用同契约状态桩。
 */
jest.mock('../../../../../../packages/ide/src/features/yuna/panelEntry', () => {
  // info 真实流式 hook
  const streaming = jest.requireActual<
    typeof import('../../../../../../packages/ide/src/features/yuna/hooks/useStreamingChat')
  >('../../../../../../packages/ide/src/features/yuna/hooks/useStreamingChat');
  // info 真实流式仓库
  const store = jest.requireActual<
    typeof import('../../../../../../packages/ide/src/features/yuna/utils/streamingStore')
  >('../../../../../../packages/ide/src/features/yuna/utils/streamingStore');
  // info 线程状态桩（import.meta 依赖）
  const threadsStub = jest.requireActual<
    typeof import('../../../../ai/yunaPanel/__tests__/helpers/embeddedChatHooks')
  >('../../../../ai/yunaPanel/__tests__/helpers/embeddedChatHooks');
  return {
    useStreamingChat: streaming.useStreamingChat,
    useStreamingChatControls: streaming.useStreamingChatControls,
    useStreamingChatSubscription: streaming.useStreamingChatSubscription,
    useThreads: threadsStub.useThreads,
    streamingStore: store.streamingStore,
    installPlatformYunaShell: () => undefined,
  };
});

// info 模型桥桩：保持未选择模型，触发 no-model 分支
jest.mock('../../../../ai/yunaPanel/modelBridge', () => ({
  readSelectedModelId: () => '',
}));

import { embeddedChatState } from '../../../../ai/yunaPanel/__tests__/helpers/embeddedChatStore';
import type { EdgeTabInfo } from '../types';
import { useEdgeYunaChat } from '../hooks/useEdgeYunaChat';

// info 事件监听器
type ShellListener = (payload: unknown) => void;

// info 当前标签
const TAB: EdgeTabInfo = { id: 'tab-1', title: '示例页', url: 'https://example.com/a' };

// info 安装测试壳
function installShell(): void {
  const listeners = new Set<ShellListener>();
  const invoke = jest.fn(async (channel: string) => {
    if (channel === 'threads:listLight') {
      return { threads: [{ id: 't1', title: '会话一' }], currentId: 't1' };
    }
    if (channel === 'threads:messages') {
      return { ok: true, messages: embeddedChatState.messages };
    }
    if (channel === 'agent:getSession') {
      return { ok: true, session: null };
    }
    return { ok: true };
  });
  (window as unknown as { yunaShell: unknown }).yunaShell = {
    invoke,
    subscribeChat: (listener: ShellListener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

describe('useEdgeYunaChat i18n', () => {
  beforeEach(() => {
    embeddedChatState.threads = [{ id: 't1', title: '会话一' }];
    embeddedChatState.currentId = 't1';
    embeddedChatState.messages = [];
    embeddedChatState.messagesThreadId = 't1';
    installShell();
  });

  it('未选择模型时展示本地化文案而非 app.noModelSelected', async () => {
    // info 翻译桩：仅映射本次断言的 key
    const t = jest.fn((key: string) =>
      key === 'app.noModelSelected' ? '请选择模型后重试' : key,
    );
    const { result } = renderHook(() => useEdgeYunaChat({ tabInfo: TAB, t }));
    await act(async () => undefined);

    await act(async () => {
      await result.current.source.sendMessage('你好');
    });

    expect(t).toHaveBeenCalledWith('app.noModelSelected');
    const content = result.current.native.persistedMessages.at(-1)?.content;
    expect(content).toBe('请选择模型后重试');
    expect(content).not.toBe('app.noModelSelected');
  });
});
