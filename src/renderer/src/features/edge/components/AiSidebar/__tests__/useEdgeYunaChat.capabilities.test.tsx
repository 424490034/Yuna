// info Edge capabilities 链路测试：permissionMode 映射自动审批、普通发送复位与未支持字段上报
import { act, renderHook } from '@testing-library/react';
import { embeddedChatState } from '../../../../ai/yunaPanel/__tests__/helpers/embeddedChatStore';
import type { EdgeTabInfo } from '../types';

// info panelEntry 完整闭包依赖 import.meta.env 与 worker，测试以契约桩替代
jest.mock(
  '../../../../../../packages/ide/src/features/yuna/panelEntry',
  () => jest.requireActual('../../../../ai/yunaPanel/__tests__/helpers/embeddedChatPanelEntry'),
);

import { useEdgeYunaChat } from '../hooks/useEdgeYunaChat';

// info 事件监听器
type ShellListener = (payload: unknown) => void;

// info 测试壳
interface MockShell {
  // info 通道调用
  invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]>;
  // info 事件订阅
  subscribeChat: (listener: ShellListener) => () => void;
}

// info 当前测试壳
let shell: MockShell;
// info 事件监听集合
let listeners: Set<ShellListener>;

// info 当前标签
const TAB: EdgeTabInfo = { id: 'tab-1', title: '示例页', url: 'https://example.com/a' };

// info 安装测试壳到 window
function installShell(): void {
  listeners = new Set<ShellListener>();
  const invoke = jest.fn(async (channel: string, ..._args: unknown[]) => {
    if (channel === 'threads:listLight') {
      return { threads: embeddedChatState.threads, currentId: embeddedChatState.currentId };
    }
    if (channel === 'threads:messages') {
      return { ok: true, messages: embeddedChatState.messages };
    }
    if (channel === 'threads:create') {
      embeddedChatState.threads = [{ id: 't2', title: '新会话' }, ...embeddedChatState.threads];
      return { id: 't2' };
    }
    return { ok: true };
  });
  shell = {
    invoke,
    subscribeChat: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  (window as unknown as { yunaShell: unknown }).yunaShell = shell;
}

// info 触发一条流式事件
function emit(payload: unknown): void {
  act(() => {
    listeners.forEach((listener) => listener(payload));
  });
}

// info 读取 chat:send 载荷
function sentPayload(): Record<string, unknown> {
  const call = shell.invoke.mock.calls.find(([channel]) => channel === 'chat:send');
  if (!call) {
    throw new Error('chat:send 未被调用');
  }
  return call[1] as Record<string, unknown>;
}

// info 读取 chat:editResend 载荷
function editResendPayload(): Record<string, unknown> {
  const call = shell.invoke.mock.calls.find(([channel]) => channel === 'chat:editResend');
  if (!call) {
    throw new Error('chat:editResend 未被调用');
  }
  return call[1] as Record<string, unknown>;
}

// info 测试用翻译函数
const T = (key: string): string => key;

// info 渲染 hook 并等首轮线程刷新落地
async function renderChatHook() {
  const rendered = renderHook(() => useEdgeYunaChat({ tabInfo: TAB, t: T }));
  await act(async () => undefined);
  return rendered;
}

// info 模拟工具审批请求
function emitToolApproval(approvalId = 'a1'): void {
  emit({ type: 'tool_approval_request', threadId: 't1', approvalId, toolName: 'Bash' });
}

describe('useEdgeYunaChat capabilities', () => {
  beforeEach(() => {
    embeddedChatState.streaming = '';
    embeddedChatState.thinking = '';
    embeddedChatState.awaitingReply = false;
    embeddedChatState.streamingThreadId = null;
    embeddedChatState.thoughtSeconds = {};
    embeddedChatState.threads = [{ id: 't1', title: '会话一' }];
    embeddedChatState.currentId = 't1';
    embeddedChatState.messages = [];
    embeddedChatState.messagesThreadId = 't1';
    embeddedChatState.toolApproval = null;
    embeddedChatState.lastTurnUsage = null;
    installShell();
  });

  it('permissionMode=auto 时自动回写工具审批，不展示审批卡', async () => {
    const { result } = await renderChatHook();

    await act(async () => {
      await result.current.sendWithCapabilities('自动放行', 'model-1', {
        permissionMode: 'auto',
      });
    });

    expect(result.current.autoApproveActive).toBe(true);
    expect(sentPayload().text).toBe('自动放行');

    emitToolApproval('a1');

    expect(shell.invoke).toHaveBeenCalledWith('agent:toolApprovalRespond', {
      approvalId: 'a1',
      approved: true,
      scope: 'session',
    });
    expect(result.current.native.toolApprovalRequest).toBeNull();
  });

  it('未传 capabilities 时保留审批卡交互', async () => {
    const { result } = await renderChatHook();

    await act(async () => {
      await result.current.source.sendMessage('普通发送');
    });

    expect(result.current.autoApproveActive).toBe(false);
    emitToolApproval('a2');

    expect(shell.invoke).not.toHaveBeenCalledWith('agent:toolApprovalRespond', expect.anything());
    expect(result.current.native.toolApprovalRequest).toEqual({
      approvalId: 'a2',
      toolName: 'Bash',
    });
  });

  it('自动审批后普通发送复位自动模式', async () => {
    const { result } = await renderChatHook();

    await act(async () => {
      await result.current.sendWithCapabilities('自动放行', undefined, {
        permissionMode: 'auto',
      });
    });
    expect(result.current.autoApproveActive).toBe(true);

    await act(async () => {
      await result.current.source.sendMessage('普通发送');
    });
    expect(result.current.autoApproveActive).toBe(false);

    emitToolApproval('a3');
    expect(result.current.native.toolApprovalRequest).toEqual({
      approvalId: 'a3',
      toolName: 'Bash',
    });
  });

  it('permissionMode=ask 不触发自动审批', async () => {
    const { result } = await renderChatHook();

    await act(async () => {
      await result.current.sendWithCapabilities('需要审批', undefined, {
        permissionMode: 'ask',
      });
    });

    expect(result.current.autoApproveActive).toBe(false);
    emitToolApproval('a4');
    expect(result.current.native.toolApprovalRequest).toEqual({
      approvalId: 'a4',
      toolName: 'Bash',
    });
  });

  it('编辑重发携带浏览器信封与可见锚点', async () => {
    const { result } = await renderChatHook();

    await act(async () => {
      await result.current.source.editResend?.(1, '改后的问题', 'model-1');
    });

    const payload = editResendPayload();
    expect(payload.threadId).toBe('t1');
    expect(payload.visibleIndex).toBe(1);
    expect(payload.text).toBe('改后的问题');
    expect(payload.featureType).toBe('browser');
    expect(payload.featureContext).toMatchObject({
      browserTab: { url: TAB.url, title: TAB.title },
    });
  });

  it('未支持的 capabilities 字段显式上报且不进入 chat:send 载荷', async () => {
    const { result } = await renderChatHook();

    await act(async () => {
      await result.current.sendWithCapabilities('带未知能力', undefined, {
        permissionMode: 'auto',
        webSearch: true,
      });
    });

    expect(result.current.unsupportedCapabilities).toEqual(['webSearch']);
    expect(sentPayload()).not.toHaveProperty('webSearch');
    expect(sentPayload()).not.toHaveProperty('permissionMode');
  });
});
