// info 终端嵌入会话测试：三模式信封、流式事件、线程新建/切换、审批回写
import { act, renderHook } from '@testing-library/react';
import { embeddedChatState } from './helpers/embeddedChatStore';
import {
  STRUCTURED_BASE_IDS,
  STRUCTURED_ITEM_IDS,
  STRUCTURED_SEND_SEGMENTS,
} from './helpers/sendSegmentsFixture';

/*
 * panelEntry 闭包含 import.meta.env / worker 动态导入，ts-jest 无法加载；
 * 以契约同形的最小实现替代：线程/流式/订阅/发送均走真实调用路径语义。
 */
jest.mock(
  '../../../../../packages/ide/src/features/yuna/panelEntry',
  () => jest.requireActual('./helpers/embeddedChatPanelEntry'),
);

// info 模型桥桩：固定默认模型 id
jest.mock('../modelBridge', () => ({ readSelectedModelId: () => 'model-default' }));

import { useYunaEmbeddedChat } from '../useYunaEmbeddedChat';

// info 事件监听
type ShellListener = (payload: unknown) => void;
// info 假壳
interface MockShell {
  // info 通道调用
  invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]>;
  // info 事件订阅
  subscribeChat: (listener: ShellListener) => () => void;
}
// info 当前假壳
let shell: MockShell;
// info 事件监听集合
let listeners: Set<ShellListener>;
// info 建会失败开关
let failCreate = false;
// info 编辑重发失败开关
let failEditResend = false;
// info 审批回写失败开关
let failApproval = false;
// info 线程模型写入失败开关
let failThreadModel = false;

// info 构造假壳并安装到 window
function installShell(): void {
  listeners = new Set<ShellListener>();
  const invoke = jest.fn(async (channel: string, ...args: unknown[]) => {
    if (channel === 'threads:listLight' || channel === 'threads:listLightScoped') {
      return { threads: embeddedChatState.threads, currentId: embeddedChatState.currentId };
    }
    if (channel === 'threads:messages') {
      return { ok: true, messages: [{ role: 'user', content: `msg-${String(args[0])}` }] };
    }
    if (channel === 'threads:create' || channel === 'threads:createScoped') {
      if (failCreate) {
        return { ok: false, error: 'thread-create-failed' };
      }
      embeddedChatState.threads = [{ id: 't2', title: '新会话' }, ...embeddedChatState.threads];
      return { id: 't2' };
    }
    if (channel === 'threads:setModelId') {
      if (failThreadModel) {
        throw new Error('set-model-failed');
      }
      const threadId = String(args[0] ?? '');
      const modelId = String(args[1] ?? '');
      embeddedChatState.threads = embeddedChatState.threads.map((row) =>
        row.id === threadId ? { ...row, modelId: modelId || undefined } : row,
      );
      return { ok: true };
    }
    if (channel === 'chat:editResend') {
      return failEditResend ? { ok: false, error: 'edit-resend-failed' } : { ok: true };
    }
    if (channel === 'threads:select' || channel === 'chat:send' || channel === 'chat:abort') {
      return { ok: true };
    }
    if (channel === 'agent:toolApprovalRespond') {
      return failApproval ? { ok: false } : { ok: true };
    }
    return {};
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

// info 触发一次流式事件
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

describe('useYunaEmbeddedChat', () => {
  beforeEach(() => {
    embeddedChatState.streaming = '';
    embeddedChatState.threads = [{ id: 't1', title: '会话一' }];
    embeddedChatState.currentId = 't1';
    embeddedChatState.toolApproval = null;
    failCreate = false;
    failEditResend = false;
    failApproval = false;
    failThreadModel = false;
    installShell();
  });

  it.each(['resident', 'claude', 'opencode'] as const)(
    '%s 模式发送携带 featureType/featureContext（含快照/cwd/sessionKey）',
    async (mode) => {
      const { result } = renderHook(() =>
        useYunaEmbeddedChat({
          mode,
          cwd: 'D:/work/demo',
          getTerminalSnapshot: () => 'snap',
          sessionKey: 'term-1',
          t: (key: string) => key,
        }),
      );

      await act(async () => {
        result.current.source.sendMessage('hello', 'model-1');
      });

      // info 真实载荷逐字段断言：resident 必须用 agent 模式（ask 会剥工具）
      const payload = sentPayload();
      expect(payload.threadId).toBe('t1');
      expect(payload.text).toBe('hello');
      expect(payload.modelId).toBe('model-1');
      expect(payload.mode).toBe('agent');
      expect(payload.featureType).toBe('terminal');
      expect(payload.featureContext).toEqual({
        mode,
        terminalSnapshot: 'snap',
        cwd: 'D:/work/demo',
        sessionKey: 'term-1',
      });
      // info 只读模式（plan/ask/debug）才会剥工具，终端 resident 不得落入
      expect(['plan', 'ask', 'debug']).not.toContain(payload.mode);
    },
  );

  it('切换 Composer 模式后源与原生态一致，发送作为 modeOverride 透传', async () => {
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'resident', t: (key: string) => key }),
    );

    // info 默认智能体模式
    expect(result.current.native.composerMode).toBe('agent');
    expect(result.current.source.composerMode).toBe('agent');

    act(() => result.current.source.setComposerMode?.('debug'));
    expect(result.current.native.composerMode).toBe('debug');
    expect(result.current.source.composerMode).toBe('debug');

    await act(async () => {
      await result.current.source.sendMessage('hello', 'model-1');
    });
    // info 模式随发送传给内核（不拼进文本）
    expect(sentPayload().mode).toBe('debug');
    expect(sentPayload().text).toBe('hello');
  });

  it('结构化片段随 chat:send 透传 parts 与知识库 id（终端信封不丢字段）', async () => {
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'resident', t: (key: string) => key }),
    );

    await act(async () => {
      await result.current.source.sendMessage(
        '请结合 总结',
        'model-1',
        STRUCTURED_SEND_SEGMENTS,
      );
    });

    const payload = sentPayload();
    expect(payload.featureType).toBe('terminal');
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

  it('编辑重发复用 chat:editResend 并携带终端信封与可见锚点', async () => {
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({
        mode: 'resident',
        cwd: 'D:/work/demo',
        getTerminalSnapshot: () => 'snap',
        t: (key: string) => key,
      }),
    );

    await act(async () => {
      await result.current.source.editResend?.(1, '改后的问题', 'model-1');
    });

    const payload = editResendPayload();
    expect(payload.threadId).toBe('t1');
    expect(payload.visibleIndex).toBe(1);
    expect(payload.text).toBe('改后的问题');
    expect(payload.modelId).toBe('model-1');
    // info 编辑重发同样走终端信封壳
    expect(payload.featureType).toBe('terminal');
    expect(payload.featureContext).toEqual({
      mode: 'resident',
      terminalSnapshot: 'snap',
      cwd: 'D:/work/demo',
    });
  });

  it('编辑重发失败追加失败气泡，保证错误可见', async () => {
    failEditResend = true;
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'resident', t: (key: string) => key }),
    );

    await act(async () => {
      await result.current.source.editResend?.(1, '改后的问题', 'model-1');
    });

    expect(result.current.native.persistedMessages.at(-1)).toMatchObject({
      role: 'assistant',
      status: 'failed',
      content: 'edit-resend-failed',
    });
  });

  it('流式 delta 写入面板流式区，done 落库为持久化消息', async () => {
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'resident', t: (key: string) => key }),
    );

    await act(async () => {
      result.current.source.sendMessage('hello');
    });
    expect(result.current.native.awaitingReply).toBe(true);

    emit({ type: 'delta', threadId: 't1', text: '部分' });
    expect(embeddedChatState.streaming).toBe('部分');

    emit({ type: 'done', threadId: 't1', text: '完整回复' });
    expect(result.current.native.awaitingReply).toBe(false);
    expect(result.current.native.persistedMessages.at(-1)?.content).toBe('完整回复');
  });

  it('新建/切换线程调用 yuna threads 并切换当前线程', async () => {
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'claude', cwd: 'D:/yuna-ai/terminal', t: (key: string) => key }),
    );

    await act(async () => {
      await result.current.source.createSession?.();
    });
    expect(shell.invoke).toHaveBeenCalledWith('threads:createScoped', 'D:/yuna-ai/terminal');
    expect(shell.invoke).toHaveBeenCalledWith('threads:messages', 't2');
    expect(result.current.native.currentId).toBe('t2');

    await act(async () => {
      await result.current.source.selectSession?.('t1');
    });
    // info 显式作用域不写窗口焦点
    expect(shell.invoke).not.toHaveBeenCalledWith('threads:select', 't1');
    expect(result.current.native.currentId).toBe('t1');
  });

  it('线程模型写入原生运行态，未显式指定模型时发送使用线程模型', async () => {
    embeddedChatState.threads = [{ id: 't1', title: '会话一', modelId: 'thread-model-1' }];
    embeddedChatState.currentId = 't1';
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'resident', t: (key: string) => key }),
    );
    // info 等挂载首轮线程刷新落地，避免旧列表覆盖断言
    await act(async () => undefined);

    expect(result.current.native.currentThreadModelId).toBe('thread-model-1');

    await act(async () => {
      await result.current.source.sendMessage('线程模型发送');
    });

    expect(sentPayload().modelId).toBe('thread-model-1');
  });

  it('线程模型写入失败时刷新真实列表并向上抛错', async () => {
    embeddedChatState.threads = [{ id: 't1', title: '会话一' }];
    embeddedChatState.currentId = 't1';
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'resident', cwd: 'D:/yuna-ai/terminal', t: (key: string) => key }),
    );
    await act(async () => undefined);

    // info 失败后回读真实线程列表（不保留乐观展示）
    const before = shell.invoke.mock.calls.filter(
      ([channel]) => channel === 'threads:listLightScoped',
    ).length;
    failThreadModel = true;
    let failure: unknown = null;
    await act(async () => {
      try {
        await result.current.native.setCurrentThreadModelId?.('thread-model-x');
      } catch (error) {
        failure = error;
      }
    });

    expect(failure).toBeInstanceOf(Error);
    const after = shell.invoke.mock.calls.filter(
      ([channel]) => channel === 'threads:listLightScoped',
    ).length;
    expect(after).toBeGreaterThan(before);
    expect(result.current.native.currentThreadModelId).toBe('');
  });

  it('改写模型写线程覆盖并刷新列表，切换线程后跟随目标线程模型', async () => {
    embeddedChatState.threads = [
      { id: 't1', title: '会话一', modelId: 'thread-model-a' },
      { id: 't2', title: '会话二', modelId: 'thread-model-b' },
    ];
    embeddedChatState.currentId = 't1';
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'resident', cwd: 'D:/yuna-ai/terminal', t: (key: string) => key }),
    );
    // info 等挂载首轮线程刷新落地，避免旧列表覆盖写入结果
    await act(async () => undefined);

    await act(async () => {
      await result.current.native.setCurrentThreadModelId?.('thread-model-c');
    });

    expect(shell.invoke).toHaveBeenCalledWith('threads:setModelId', 't1', 'thread-model-c');
    expect(result.current.native.currentThreadModelId).toBe('thread-model-c');

    await act(async () => {
      await result.current.source.selectSession?.('t2');
    });
    expect(result.current.native.currentThreadModelId).toBe('thread-model-b');

    await act(async () => {
      await result.current.source.sendMessage('切换后发送');
    });
    expect(sentPayload().modelId).toBe('thread-model-b');
  });

  it('tool_approval_request 渲染审批卡并回写 agent:toolApprovalRespond', async () => {
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'opencode', t: (key: string) => key }),
    );

    emit({ type: 'tool_approval_request', threadId: 't1', approvalId: 'a1', toolName: 'Bash' });
    expect(result.current.native.toolApprovalRequest).toEqual({
      approvalId: 'a1',
      toolName: 'Bash',
    });

    await act(async () => {
      await result.current.native.respondToolApproval(true);
    });
    expect(shell.invoke).toHaveBeenCalledWith('agent:toolApprovalRespond', {
      approvalId: 'a1',
      approved: true,
    });
    expect(result.current.native.toolApprovalRequest).toBeNull();
  });

  it('审批回写失败保留卡片并给出可见错误，重试成功后可清除', async () => {
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'opencode', t: (key: string) => key }),
    );

    emit({ type: 'tool_approval_request', threadId: 't1', approvalId: 'a1', toolName: 'Bash' });
    failApproval = true;

    await act(async () => {
      await result.current.native.respondToolApproval(true);
    });

    expect(result.current.native.toolApprovalRequest).toMatchObject({
      approvalId: 'a1',
      submitError: 'agent.toolApproval.respondFailed',
    });

    // info 重试成功后清卡
    failApproval = false;
    await act(async () => {
      await result.current.native.respondToolApproval(true);
    });

    expect(result.current.native.toolApprovalRequest).toBeNull();
  });

  it('无会话发送自动建会（cwd 作为线程根）后再发送', async () => {
    embeddedChatState.threads = [];
    embeddedChatState.currentId = null;
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'resident', cwd: 'D:/work/demo', t: (key: string) => key }),
    );

    await act(async () => {
      result.current.source.sendMessage('hello');
    });

    const channels = shell.invoke.mock.calls.map(([channel]) => channel);
    expect(channels).toContain('threads:createScoped');
    expect(channels.indexOf('threads:createScoped')).toBeLessThan(channels.indexOf('chat:send'));
    expect(shell.invoke).toHaveBeenCalledWith('threads:createScoped', 'D:/work/demo');
    expect(sentPayload().threadId).toBe('t2');
    expect(sentPayload().mode).toBe('agent');
  });

  it('建会失败给出可见错误且不发送', async () => {
    embeddedChatState.threads = [];
    embeddedChatState.currentId = null;
    failCreate = true;
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'resident', cwd: 'D:/yuna-ai/terminal', t: (key: string) => key }),
    );

    await act(async () => {
      result.current.source.sendMessage('hello');
    });

    const channels = shell.invoke.mock.calls.map(([channel]) => channel);
    expect(channels).not.toContain('chat:send');
    expect(result.current.native.persistedMessages.at(-1)?.content).toBe('app.chatSendFailed');
  });

  it('四个交互门由面板真实承载，不再降级中止本轮', async () => {
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'resident', cwd: 'D:/yuna-ai/terminal', t: (key: string) => key }),
    );

    emit({ type: 'cfg_approval_request', threadId: 't1', approvalId: 'c1' });
    emit({ type: 'user_input_request', threadId: 't1', request: { requestId: 'u1' } });
    emit({ type: 'agent_mistake_limit', threadId: 't1', recoveryId: 'm1' });
    emit({ type: 'agent_first_chunk_gate', threadId: 't1', gateId: 'g1' });

    expect(shell.invoke).not.toHaveBeenCalledWith('chat:abort', expect.anything());
    expect(result.current.native.cfgApprovalRequest?.approvalId).toBe('c1');
    expect(result.current.native.userInputRequest?.requestId).toBe('u1');
    expect(result.current.native.mistakeLimitRequest?.recoveryId).toBe('m1');
    expect(result.current.native.firstChunkGateRequest?.gateId).toBe('g1');
  });

  it('cfg 审批与用户输入回写走真实主进程通道并清卡', async () => {
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({ mode: 'resident', cwd: 'D:/yuna-ai/terminal', t: (key: string) => key }),
    );

    emit({ type: 'cfg_approval_request', threadId: 't1', approvalId: 'c1' });
    await act(async () => {
      await result.current.native.respondCfgApproval?.('session');
    });
    expect(shell.invoke).toHaveBeenCalledWith('agent:cfgApprovalRespond', {
      approvalId: 'c1',
      decision: 'session',
    });
    expect(result.current.native.cfgApprovalRequest).toBeNull();

    emit({ type: 'user_input_request', threadId: 't1', request: { requestId: 'u1' } });
    await act(async () => {
      await result.current.native.onUserInputSubmit?.({ answers: { q1: 'A' } });
    });
    expect(shell.invoke).toHaveBeenCalledWith('agent:userInputRespond', {
      requestId: 'u1',
      answers: { q1: 'A' },
    });
    expect(result.current.native.userInputRequest).toBeNull();
  });
});
