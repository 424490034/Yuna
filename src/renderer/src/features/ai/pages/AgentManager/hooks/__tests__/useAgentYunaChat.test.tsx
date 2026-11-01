// info AgentManager yuna 会话测试：app 信封、流式、自动建会、审批、切 Agent 线程
import { act, renderHook, waitFor } from '@testing-library/react';
import { embeddedChatState } from '../../../../yunaPanel/__tests__/helpers/embeddedChatStore';
import {
  STRUCTURED_BASE_IDS,
  STRUCTURED_ITEM_IDS,
  STRUCTURED_SEND_SEGMENTS,
} from '../../../../yunaPanel/__tests__/helpers/sendSegmentsFixture';

// info panelEntry 闭包含 import.meta.env，使用契约同形桩
jest.mock(
  '../../../../../../../packages/ide/src/features/yuna/panelEntry',
  () => jest.requireActual('../../../../yunaPanel/__tests__/helpers/embeddedChatPanelEntry'),
);

// info 模型桥桩：固定默认模型 id
jest.mock('../../../../yunaPanel/modelBridge', () => ({ readSelectedModelId: () => 'model-default' }));

import { useAgentYunaChat } from '../useAgentYunaChat';
import { AGENT_THREAD_MAP_STORAGE_KEY } from '../../utils/agentThreadBinding';

// info 事件监听
type ShellListener = (payload: unknown) => void;

// info 假壳调用签名
type InvokeCall = [string, ...unknown[]];

// info 当前假壳
let invoke: jest.Mock<Promise<unknown>, InvokeCall>;
// info 事件监听集合
let listeners: Set<ShellListener>;
// info 线程列表
let threadRows: Array<{ id: string; title: string; modelId?: string }>;
// info 建会失败开关
let failCreate = false;

// info 安装假壳
function installShell(): void {
  listeners = new Set<ShellListener>();
  invoke = jest.fn(async (channel: string, ...args: unknown[]) => {
    if (channel === 'threads:listLight') {
      return { threads: threadRows };
    }
    if (channel === 'threads:messages') {
      return {
        ok: true,
        messages: [{ role: 'user', content: `history-${String(args[0])}` }],
      };
    }
    if (channel === 'threads:create') {
      if (failCreate) {
        return { ok: false, error: 'thread-create-failed' };
      }
      threadRows = [{ id: 'created-1', title: '新会话' }, ...threadRows];
      return { id: 'created-1' };
    }
    if (channel === 'threads:setModelId') {
      const threadId = String(args[0] ?? '');
      const modelId = String(args[1] ?? '');
      threadRows = threadRows.map((row) =>
        row.id === threadId ? { ...row, modelId: modelId || undefined } : row,
      );
      embeddedChatState.threads = threadRows;
      return { ok: true };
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

// info 触发一次流式事件
function emit(payload: unknown): void {
  act(() => {
    listeners.forEach((listener) => listener(payload));
  });
}

// info 读取 chat:send 载荷
function sentPayload(): Record<string, unknown> {
  const call = invoke.mock.calls.find(([channel]) => channel === 'chat:send');
  if (!call) {
    throw new Error('chat:send 未被调用');
  }
  return call[1] as Record<string, unknown>;
}

// info 写入 Agent 线程绑定（保留已有键）
function bindAgent(agentId: string, threadId: string): void {
  const raw = window.localStorage.getItem(AGENT_THREAD_MAP_STORAGE_KEY);
  const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
  window.localStorage.setItem(
    AGENT_THREAD_MAP_STORAGE_KEY,
    JSON.stringify({ ...map, [agentId]: threadId }),
  );
}

describe('useAgentYunaChat', () => {
  beforeEach(() => {
    window.localStorage.clear();
    threadRows = [
      { id: 't1', title: 'A 会话' },
      { id: 't2', title: 'B 会话' },
    ];
    failCreate = false;
    embeddedChatState.streaming = '';
    embeddedChatState.threads = threadRows;
    embeddedChatState.currentId = null;
    embeddedChatState.messages = [];
    embeddedChatState.messagesThreadId = null;
    embeddedChatState.toolApproval = null;
    installShell();
    bindAgent('agent-a', 't1');
    bindAgent('agent-b', 't2');
  });

  it('发送走 app 域信封并携带智能体身份', async () => {
    const { result } = renderHook(() =>
      useAgentYunaChat({ agentId: 'agent-a', t: (key: string) => key }),
    );
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    await act(async () => {
      await result.current.source.sendMessage('hello', 'model-1');
    });

    const payload = sentPayload();
    expect(payload.threadId).toBe('t1');
    expect(payload.text).toBe('hello');
    expect(payload.mode).toBe('agent');
    expect(payload.modelId).toBe('model-1');
    expect(payload.featureType).toBe('app');
    expect(payload.featureContext).toEqual({
      agentId: 'agent-a',
      agentType: 'claudeCode',
    });
  });

  it('结构化片段随 chat:send 透传 parts 与知识库 id（app 信封不丢字段）', async () => {
    const { result } = renderHook(() =>
      useAgentYunaChat({ agentId: 'agent-a', t: (key: string) => key }),
    );
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    await act(async () => {
      await result.current.source.sendMessage(
        '请结合 总结',
        'model-1',
        STRUCTURED_SEND_SEGMENTS,
      );
    });

    const payload = sentPayload();
    expect(payload.featureType).toBe('app');
    expect(payload.featureContext).toEqual({
      agentId: 'agent-a',
      agentType: 'claudeCode',
    });
    expect(payload.parts).toEqual([
      { kind: 'text', text: '请结合' },
      { kind: 'knowledge_base_ref', baseId: 12, name: '产品库' },
      { kind: 'file_ref', relPath: 'docs/spec.md', label: '规格说明' },
      {
        kind: 'image_ref',
        relPath: 'assets/shot.png',
        mimeType: 'image/png',
        sizeBytes: 1024,
        width: 320,
        height: 200,
        sha256: 'sha-fixture',
      },
      { kind: 'knowledge_item_ref', itemId: 'item-9', baseId: 12, name: '接口文档' },
      { kind: 'text', text: '总结' },
    ]);
    expect(payload.knowledgeBaseIds).toEqual(STRUCTURED_BASE_IDS);
    expect(payload.knowledgeItemIds).toEqual(STRUCTURED_ITEM_IDS);
  });

  it('流式 delta 写入流式区，done 落库为持久化消息', async () => {
    const { result } = renderHook(() =>
      useAgentYunaChat({ agentId: 'agent-a', t: (key: string) => key }),
    );
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    await act(async () => {
      await result.current.source.sendMessage('hello');
    });
    expect(result.current.native.awaitingReply).toBe(true);

    emit({ type: 'delta', threadId: 't1', text: '部分' });
    expect(embeddedChatState.streaming).toBe('部分');

    emit({ type: 'done', threadId: 't1', text: '完整回复' });
    expect(result.current.native.awaitingReply).toBe(false);
    expect(result.current.native.persistedMessages.at(-1)?.content).toBe('完整回复');
  });

  it('无绑定时先建会再发送', async () => {
    window.localStorage.clear();
    const { result } = renderHook(() =>
      useAgentYunaChat({ agentId: 'agent-new', t: (key: string) => key }),
    );
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    await act(async () => {
      await result.current.source.sendMessage('hello');
    });

    const channels = invoke.mock.calls.map(([channel]) => channel);
    expect(channels.indexOf('threads:create')).toBeLessThan(channels.indexOf('chat:send'));
    expect(sentPayload().threadId).toBe('created-1');
  });

  it('建会失败时不发送并展示可见失败气泡', async () => {
    window.localStorage.clear();
    failCreate = true;
    const { result } = renderHook(() =>
      useAgentYunaChat({ agentId: 'agent-new', t: (key: string) => key }),
    );
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    await act(async () => {
      await result.current.source.sendMessage('hello');
    });

    expect(invoke.mock.calls.map(([channel]) => channel)).not.toContain('chat:send');
    expect(result.current.native.persistedMessages.at(-1)?.content).toBe('app.chatSendFailed');
  });

  it('线程模型写入原生运行态，改写模型写线程覆盖并用于发送', async () => {
    threadRows = [
      { id: 't1', title: 'A 会话', modelId: 'thread-model-a' },
      { id: 't2', title: 'B 会话', modelId: 'thread-model-b' },
    ];
    embeddedChatState.threads = threadRows;
    const { result } = renderHook(() =>
      useAgentYunaChat({ agentId: 'agent-a', t: (key: string) => key }),
    );
    await waitFor(() => expect(result.current.native.currentId).toBe('t1'));

    expect(result.current.native.currentThreadModelId).toBe('thread-model-a');

    await act(async () => {
      await result.current.native.setCurrentThreadModelId?.('thread-model-c');
    });
    expect(invoke).toHaveBeenCalledWith('threads:setModelId', 't1', 'thread-model-c');
    expect(result.current.native.currentThreadModelId).toBe('thread-model-c');

    await act(async () => {
      await result.current.source.sendMessage('线程模型发送');
    });
    expect(sentPayload().modelId).toBe('thread-model-c');
  });

  it('tool_approval_request 渲染审批卡并回写 agent:toolApprovalRespond', async () => {
    const { result } = renderHook(() =>
      useAgentYunaChat({ agentId: 'agent-a', t: (key: string) => key }),
    );
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    emit({ type: 'tool_approval_request', threadId: 't1', approvalId: 'a1', toolName: 'Bash' });
    expect(result.current.native.toolApprovalRequest).toEqual({
      approvalId: 'a1',
      toolName: 'Bash',
    });

    await act(async () => {
      await result.current.native.respondToolApproval(true);
    });
    expect(invoke).toHaveBeenCalledWith('agent:toolApprovalRespond', {
      approvalId: 'a1',
      approved: true,
    });
    expect(result.current.native.toolApprovalRequest).toBeNull();
  });

  it('切换 Agent 后发送到对应线程并加载各自历史', async () => {
    const { result, rerender } = renderHook(
      ({ agentId }: { agentId: string }) =>
        useAgentYunaChat({ agentId, t: (key: string) => key }),
      { initialProps: { agentId: 'agent-a' } },
    );
    await waitFor(() => expect(result.current.native.currentId).toBe('t1'));

    rerender({ agentId: 'agent-b' });
    await waitFor(() => expect(result.current.native.currentId).toBe('t2'));
    expect(result.current.native.persistedMessages.at(0)?.content).toBe('history-t2');

    await act(async () => {
      await result.current.source.sendMessage('hello');
    });
    expect(sentPayload().threadId).toBe('t2');
    expect(sentPayload().featureContext).toEqual({
      agentId: 'agent-b',
      agentType: 'claudeCode',
    });
  });

  it('四个交互门由面板真实承载，不再降级中止本轮', async () => {
    const { result } = renderHook(() =>
      useAgentYunaChat({ agentId: 'agent-a', t: (key: string) => key }),
    );
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    emit({ type: 'cfg_approval_request', threadId: 't1', approvalId: 'c1' });
    emit({ type: 'user_input_request', threadId: 't1', request: { requestId: 'u1' } });
    emit({ type: 'agent_mistake_limit', threadId: 't1', recoveryId: 'm1' });
    emit({ type: 'agent_first_chunk_gate', threadId: 't1', gateId: 'g1' });

    expect(invoke).not.toHaveBeenCalledWith('chat:abort', expect.anything());
    expect(result.current.native.cfgApprovalRequest?.approvalId).toBe('c1');
    expect(result.current.native.userInputRequest?.requestId).toBe('u1');
    expect(result.current.native.mistakeLimitRequest?.recoveryId).toBe('m1');
    expect(result.current.native.firstChunkGateRequest?.gateId).toBe('g1');
  });
});
