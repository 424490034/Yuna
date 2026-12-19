// info useYunaPanelProps 集成单测：审批绑定、消息投影、错误重试与 Token 用量
import type { JSX } from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { YunaPanelChatSource, YunaPanelNativeRuntime } from '../types';
import { useYunaPanelProps } from '../useYunaPanelProps';
import { message } from 'antd';
import { STRUCTURED_SEND_SEGMENTS } from './helpers/sendSegmentsFixture';
import { composerSegmentsStore } from '../../../../../packages/ide/src/features/yuna/panelEntry';

// info 轻量 antd 桩：只验证失败提示，不渲染真实 message 容器
jest.mock('antd', () => ({ message: { error: jest.fn() } }));

// info 失败提示桩
const mockMessageError = message.error as jest.Mock;

// info 模型桥桩：测试内可切换是否有可用模型
const mockModelBridgeState = {
  modelPickerItems: [{ id: 'model-1', label: 'Model 1', description: '', providerLabel: '' }],
  defaultModel: 'model-1',
  selectedModelLabel: 'Model 1',
  hasUsableModel: true,
  status: 'ready' as const,
  error: null as string | null,
  saving: false,
  onModelChange: jest.fn(),
};

// info 隔离 nodeServer 设置加载，仅验证面板装配与发送字段
jest.mock('../modelBridge', () => ({
  // info 模型桥按线程模型优先派生面板当前模型（与真实 hook 同口径）
  useYunaModelBridge: (params?: { threadModelId?: string }) => {
    const threadModelId = params?.threadModelId?.trim() ?? '';
    const effectiveModel = threadModelId || mockModelBridgeState.defaultModel;
    return {
      ...mockModelBridgeState,
      defaultModel: effectiveModel,
      selectedModelLabel:
        effectiveModel === mockModelBridgeState.defaultModel
          ? mockModelBridgeState.selectedModelLabel
          : effectiveModel,
    };
  },
  readSelectedModelId: () => mockModelBridgeState.defaultModel,
  // info 模型编辑能力桩：仅验证面板 props 装配，不触达设置通道
  useYunaModelOptions: () => ({
    getThinkingLevel: () => 'high',
    onThinkingLevelChange: jest.fn(),
    getMaxContext: () => false,
    onMaxContextChange: jest.fn(),
    getMultimodal: () => false,
    onMultimodalChange: jest.fn(),
  }),
}));

// info panelEntry 闭包依赖 import.meta.env，测试以最小契约替代
jest.mock('../../../../../packages/ide/src/features/yuna/panelEntry', () => {
  // info 真实 wire 文本序列化器（纯函数，不依赖 import.meta）
  const composerSegments = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/utils/composerSegments')
  >('../../../../../packages/ide/src/features/yuna/utils/composerSegments');
  // info 真实附件落盘/拖拽 hook（宿主接线验证走真实实现）
  const attachments = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/hooks/useComposerAttachments')
  >('../../../../../packages/ide/src/features/yuna/hooks/useComposerAttachments');
  // info 真实消息 parts 还原器（内联编辑重发走真实片段转换）
  const messageParts = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/utils/messageParts')
  >('../../../../../packages/ide/src/features/yuna/utils/messageParts');
  // info I18n 上下文桩
  const I18nContext = jest.requireActual<typeof import('react')>('react').createContext(null);
  // info 输入片段 store（真实实现）
  const composerStore = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/utils/composerStore')
  >('../../../../../packages/ide/src/features/yuna/utils/composerStore');
  const agentTurnFocus = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/utils/agentTurnFocus')
  >('../../../../../packages/ide/src/features/yuna/utils/agentTurnFocus');
  return {
    composerSegmentsStore: composerStore.composerSegmentsStore,
    useI18n: () => ({
      t: (key: string) => key,
      locale: 'zh-CN',
      setLocale: () => undefined,
    }),
    I18nProvider: ({ children }: { children?: import('react').ReactNode }) =>
      jest.requireActual<typeof import('react')>('react').createElement(
        I18nContext.Provider,
        { value: null },
        children,
      ),
    useChatAutoScrollEnabled: () => true,
    buildConversationRenderKey: agentTurnFocus.buildConversationRenderKey,
    useMessagesScroll: () => ({
      messagesViewportRef: { current: null },
      messagesTrackRef: { current: null },
      showScrollToBottomButton: false,
      onMessagesScroll: () => undefined,
      scrollMessagesToBottom: () => undefined,
      scheduleMessagesScrollToBottom: () => undefined,
      registerProgrammaticBottomScrollWrite: () => undefined,
    }),
    segmentsToWireText: composerSegments.segmentsToWireText,
    userMessageToSegments: composerSegments.userMessageToSegments,
    partsToSegments: messageParts.partsToSegments,
    useComposerAttachments: attachments.useComposerAttachments,
  };
});

// info 审批卡集成桩：点击真实面板回调，验证直达旧内核
function ApprovalHarness({ chat }: { chat: YunaPanelChatSource }): JSX.Element {
  const props = useYunaPanelProps({ chat });
  return (
    <div>
      <span data-testid="approval-id">{props.toolApprovalRequest?.approvalId ?? ''}</span>
      <button type="button" onClick={() => props.respondToolApproval(true)}>
        allow
      </button>
      <button type="button" onClick={() => props.respondToolApproval(false)}>
        deny
      </button>
      <button type="button" onClick={() => props.onAllowAlwaysToolApproval?.()}>
        always
      </button>
    </div>
  );
}

// info 构造真实形态的对话源
function createSource(overrides: Partial<YunaPanelChatSource> = {}): YunaPanelChatSource {
  return {
    messages: [],
    isStreaming: false,
    sendMessage: jest.fn(),
    stopGeneration: jest.fn(),
    activeSessionId: 'session-1',
    ...overrides,
  };
}

// info 构造原生 yuna 运行态（缺省单线程空消息）
function createNative(overrides: Partial<YunaPanelNativeRuntime> = {}): YunaPanelNativeRuntime {
  return {
    persistedMessages: [],
    messagesThreadId: 'thread-native',
    currentId: 'thread-native',
    awaitingReply: false,
    lastTurnUsage: null,
    thoughtSecondsByThread: {},
    streamStartedAtRef: { current: null },
    firstTokenAtRef: { current: null },
    toolApprovalRequest: null,
    respondToolApproval: jest.fn(),
    ...overrides,
  };
}

describe('useYunaPanelProps', () => {
  beforeEach(() => {
    mockModelBridgeState.modelPickerItems = [
      { id: 'model-1', label: 'Model 1', description: '', providerLabel: '' },
    ];
    mockModelBridgeState.defaultModel = 'model-1';
    mockModelBridgeState.selectedModelLabel = 'Model 1';
    mockModelBridgeState.hasUsableModel = true;
    mockModelBridgeState.error = null;
    mockModelBridgeState.saving = false;
    mockModelBridgeState.onModelChange.mockClear();
    mockMessageError.mockClear();
  });

  it('pendingApprovals 映射为审批卡 props，批准/拒绝/始终允许回写旧内核', () => {
    // info 旧内核审批回调
    const approveApproval = jest.fn();
    const denyApproval = jest.fn();
    const alwaysAllowApproval = jest.fn();
    const chat = createSource({
      pendingApprovals: [
        { approvalId: 'a1', toolName: 'Bash', toolArgs: { command: 'git status' } },
      ],
      approveApproval,
      denyApproval,
      alwaysAllowApproval,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));

    expect(result.current.toolApprovalRequest).toMatchObject({
      approvalId: 'a1',
      toolName: 'Bash',
      command: 'git status',
    });

    act(() => result.current.respondToolApproval(true));
    expect(approveApproval).toHaveBeenCalledWith('a1');

    act(() => result.current.respondToolApproval(false));
    expect(denyApproval).toHaveBeenCalledWith('a1');

    act(() => result.current.onAllowAlwaysToolApproval?.());
    expect(alwaysAllowApproval).toHaveBeenCalledWith('a1');
  });

  it('过滤尾部空 assistant，并映射思考/工具过程与用量', () => {
    const chat = createSource({
      messages: [
        { id: 'u1', role: 'user', content: '你好' },
        {
          id: 'a1',
          role: 'assistant',
          content: '答案',
          thinking: '先想一下',
          tokenUsage: { inputTokens: 3, outputTokens: 4 },
        },
        { id: 'a2', role: 'assistant', content: '' },
      ],
      isStreaming: true,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));

    expect(result.current.persistedMessages).toHaveLength(2);
    expect(result.current.persistedMessages[1]?.thinking).toBe('先想一下');
    expect(result.current.persistedMessages[1]?.content).not.toContain('> **思考**');
    expect(result.current.persistedMessages[1]?.content).toBe('答案');
    expect(result.current.lastTurnUsage).toEqual({ inputTokens: 3, outputTokens: 4 });
    expect(result.current.awaitingReply).toBe(false);
  });

  it('流式失败展示错误态并通过重试入口原样重发用户消息', () => {
    // info 真实发送回调
    const sendMessage = jest.fn();
    const chat = createSource({
      messages: [
        { id: 'u1', role: 'user', content: '问题' },
        { id: 'a1', role: 'assistant', content: '' },
      ],
      errorMessage: '服务不可用',
      sendMessage,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));

    expect(result.current.persistedMessages[1]).toMatchObject({
      role: 'assistant',
      content: '服务不可用',
      status: 'failed',
    });

    act(() => result.current.onRetryFailedAssistant?.(1));
    expect(sendMessage).toHaveBeenCalledWith('问题', 'model-1');
  });

  it('失败重试优先走内核锚点重生成，避免重复追加用户消息', () => {
    // info 内核锚点重生成与兜底发送
    const regenerateFrom = jest.fn();
    const sendMessage = jest.fn();
    const chat = createSource({
      messages: [
        { id: 'u1', role: 'user', content: '问题' },
        { id: 'a1', role: 'assistant', content: '' },
      ],
      errorMessage: '服务不可用',
      regenerateFrom,
      sendMessage,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));
    act(() => result.current.onRetryFailedAssistant?.(1));

    expect(regenerateFrom).toHaveBeenCalledWith('u1', 'model-1');
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('锚点不在当前内核时降级为真实重发用户内容', () => {
    // info 内核锚点重生成与兜底发送
    const regenerateFrom = jest.fn();
    const sendMessage = jest.fn();
    const chat = createSource({
      messages: [
        { id: 'h1', role: 'user', content: '历史问题' },
        { id: 'h2', role: 'assistant', content: '历史回答' },
      ],
      errorMessage: '超时',
      regenerateFrom,
      canRegenerateFrom: () => false,
      sendMessage,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));
    act(() => result.current.onRetryFailedAssistant?.(1));

    expect(regenerateFrom).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledWith('历史问题', 'model-1');
  });

  it('纯附件用户消息重试用附件占位文案而非静默 no-op', () => {
    // info 内核锚点重生成与兜底发送
    const regenerateFrom = jest.fn();
    const sendMessage = jest.fn();
    const chat = createSource({
      messages: [
        { id: 'u1', role: 'user', content: '', files: [{ name: 'a.png' }] },
        { id: 'a1', role: 'assistant', content: '' },
      ],
      errorMessage: '超时',
      regenerateFrom,
      canRegenerateFrom: () => true,
      sendMessage,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));
    act(() => result.current.onRetryFailedAssistant?.(1));

    expect(regenerateFrom).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(String(sendMessage.mock.calls[0]?.[0])).toContain('a.png');
  });

  it('选择模型后发送消息透传 modelId 到旧内核请求字段', () => {
    // info 旧内核真实发送回调
    const sendMessage = jest.fn();
    const chat = createSource({ sendMessage });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));

    // info 面板模型 props 来自 yuna 设置派生
    expect(result.current.defaultModel).toBe('model-1');
    expect(result.current.modelPickerItems).toHaveLength(1);

    act(() => composerSegmentsStore.forScope(result.current.composerScope).setMain([{ id: 's1', kind: 'text', text: '你好' }]));
    expect(result.current.composerSendReady).toBe(true);
    expect(result.current.sharedComposerProps.onSend).toBeDefined();
    act(() => result.current.sharedComposerProps.onSend?.());

    expect(sendMessage).toHaveBeenCalledWith('你好', 'model-1');
  });

  it('输入区结构化片段随发送透传到宿主 sendMessage（不降级为纯文本）', () => {
    // info 旧内核发送回调：断言片段作为第三参透传
    const sendMessage = jest.fn();
    const chat = createSource({ sendMessage });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));
    act(() => composerSegmentsStore.forScope(result.current.composerScope).setMain(STRUCTURED_SEND_SEGMENTS));
    act(() => result.current.sharedComposerProps.onSend?.());

    expect(sendMessage).toHaveBeenCalledTimes(1);
    // info wire 文本保留知识库/文件引用，结构化片段随第三参透传
    const text = String(sendMessage.mock.calls[0]?.[0]);
    expect(text).toContain('@kb:12');
    expect(text).toContain('@docs/spec.md');
    expect(text).toContain('@assets/shot.png');
    expect(sendMessage).toHaveBeenCalledWith(text, 'model-1', STRUCTURED_SEND_SEGMENTS);
  });

  it('原生线程存在用户消息时启用内联编辑重发，并把编辑内容送入编辑器', () => {
    // info 编辑重发真实回写
    const editResend = jest.fn();
    const chat = createSource({ editResend });
    const native = createNative({
      persistedMessages: [
        { role: 'user', content: '旧问题' },
        { role: 'assistant', content: '旧回答' },
      ],
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat, native }));

    // info 有当前线程与原生消息时开启能力
    expect(result.current.composerSendReady).toBe(true);

    // info 锚点与内容进入现有内联编辑器状态（不另造状态）
    act(() => result.current.onStartInlineResend(0, '旧问题'));
    expect(result.current.resendFromUserIndex).toBe(0);
    expect(composerSegmentsStore.forScope(result.current.composerScope).getInline()).toEqual([
      expect.objectContaining({ kind: 'text', text: '旧问题' }),
    ]);

    // info 内联发送走编辑重发而非追加普通消息
    act(() => result.current.sharedComposerProps.onSend?.());
    expect(editResend).toHaveBeenCalledWith(0, '旧问题', 'model-1');
  });

  it('内联编辑重发保留消息 parts 中的文件引用并随载荷透传', () => {
    // info 编辑重发真实回写
    const editResend = jest.fn();
    const chat = createSource({ editResend });
    const parts = [
      { kind: 'text' as const, text: '看下' },
      { kind: 'file_ref' as const, relPath: 'docs/spec.md' },
    ];
    const native = createNative({
      persistedMessages: [{ role: 'user', content: '看下', parts }],
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat, native }));
    act(() => result.current.onStartInlineResend(0, '看下', parts));

    // info 文件片段进入编辑器并保留 chip 元数据
    expect(composerSegmentsStore.forScope(result.current.composerScope).getInline()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'text', text: '看下' }),
        expect.objectContaining({ kind: 'file', path: 'docs/spec.md' }),
      ]),
    );

    act(() => result.current.sharedComposerProps.onSend?.());
    const [visibleIndex, text, modelId, segments] = editResend.mock.calls[0] ?? [];
    expect(visibleIndex).toBe(0);
    expect(String(text)).toContain('@docs/spec.md');
    expect(modelId).toBe('model-1');
    expect(segments).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'file', path: 'docs/spec.md' })]),
    );
  });

  it('模型胶囊浮层受控开合，模型 props 与回写回调透传面板', async () => {
    // info 面板模型浮层由宿主状态控制，选择结果回写 yuna 设置
    const { result } = renderHook(() => useYunaPanelProps({ chat: createSource() }));

    expect(result.current.onModelChange).toBeDefined();
    expect(result.current.sharedComposerProps.modelPickerOpen).toBe(false);

    act(() => result.current.sharedComposerProps.setModelPickerOpen(true));
    expect(result.current.sharedComposerProps.modelPickerOpen).toBe(true);

    await act(async () => {
      await result.current.onModelChange?.('model-2');
    });
    expect(mockModelBridgeState.onModelChange).toHaveBeenCalledWith('model-2');
  });

  it('线程模型优先用于面板显示与发送，切换线程后跟随目标线程模型', () => {
    // info 旧内核发送回调
    const sendMessage = jest.fn();
    const chat = createSource({ sendMessage });
    const { result, rerender } = renderHook(
      ({ threadModelId }: { threadModelId: string }) =>
        useYunaPanelProps({
          chat,
          native: createNative({ currentThreadModelId: threadModelId }),
        }),
      { initialProps: { threadModelId: 'thread-model-a' } },
    );

    // info 面板显示线程模型而非全局默认
    expect(result.current.defaultModel).toBe('thread-model-a');

    act(() => composerSegmentsStore.forScope(result.current.composerScope).setMain([{ id: 's1', kind: 'text', text: '你好' }]));
    act(() => result.current.sharedComposerProps.onSend?.());
    expect(sendMessage).toHaveBeenCalledWith('你好', 'thread-model-a');

    // info 切换线程后发送改用新线程模型
    rerender({ threadModelId: 'thread-model-b' });
    expect(result.current.defaultModel).toBe('thread-model-b');
    act(() => composerSegmentsStore.forScope(result.current.composerScope).setMain([{ id: 's2', kind: 'text', text: '切换' }]));
    act(() => result.current.sharedComposerProps.onSend?.());
    expect(sendMessage).toHaveBeenLastCalledWith('切换', 'thread-model-b');
  });

  it('线程存在时改模型写线程覆盖，无当前线程时回退全局设置', async () => {
    // info 线程模型写入器
    const setCurrentThreadModelId = jest.fn(async (_modelId: string) => undefined);
    const chat = createSource({ activeSessionId: null });
    const { result, rerender } = renderHook(
      ({ withThread }: { withThread: boolean }) =>
        useYunaPanelProps({
          chat,
          native: withThread
            ? createNative({ currentThreadModelId: 'model-1', setCurrentThreadModelId })
            : undefined,
        }),
      { initialProps: { withThread: true } },
    );

    await act(async () => {
      await result.current.onModelChange?.('model-2');
    });
    expect(setCurrentThreadModelId).toHaveBeenCalledWith('model-2');
    expect(mockModelBridgeState.onModelChange).not.toHaveBeenCalled();

    // info 无当前线程时改模型写全局设置
    rerender({ withThread: false });
    await act(async () => {
      await result.current.onModelChange?.('model-3');
    });
    expect(mockModelBridgeState.onModelChange).toHaveBeenCalledWith('model-3');
  });

  it('线程模型保存期间胶囊 loading，成功后复位', async () => {
    // info 延迟写入，模拟主进程保存耗时
    let resolveSave: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSave = resolve;
    });
    const setCurrentThreadModelId = jest.fn(() => pending);
    const { result } = renderHook(() =>
      useYunaPanelProps({
        chat: createSource(),
        native: createNative({ currentThreadModelId: 'model-1', setCurrentThreadModelId }),
      }),
    );

    let task: Promise<void> = Promise.resolve();
    act(() => {
      task = result.current.onModelChange?.('model-2') ?? Promise.resolve();
    });
    expect(result.current.sharedComposerProps.modelSaving).toBe(true);

    await act(async () => {
      resolveSave();
      await task;
    });

    expect(result.current.sharedComposerProps.modelSaving).toBe(false);
    expect(mockMessageError).not.toHaveBeenCalled();
  });

  it('线程模型保存失败时提示并复位 loading（列表刷新由线程层负责）', async () => {
    // info 写入失败
    const setCurrentThreadModelId = jest.fn(async () => {
      throw new Error('set-model-failed');
    });
    const { result } = renderHook(() =>
      useYunaPanelProps({
        chat: createSource(),
        native: createNative({ currentThreadModelId: 'model-1', setCurrentThreadModelId }),
      }),
    );

    await act(async () => {
      await result.current.onModelChange?.('model-2');
    });

    expect(mockMessageError).toHaveBeenCalledWith('modelPicker.saveFailed');
    expect(result.current.sharedComposerProps.modelSaving).toBe(false);
  });

  it('全局模型保存失败时提示并复位 loading', async () => {
    // info 全局写入失败
    mockModelBridgeState.onModelChange.mockImplementationOnce(async () => {
      throw new Error('save-failed');
    });
    const { result } = renderHook(() => useYunaPanelProps({ chat: createSource() }));

    await act(async () => {
      await result.current.onModelChange?.('model-2');
    });

    expect(mockMessageError).toHaveBeenCalledWith('modelPicker.saveFailed');
    expect(result.current.sharedComposerProps.modelSaving).toBe(false);
  });

  it('线程无模型覆盖时回落全局默认模型显示与发送', () => {
    // info 旧内核发送回调
    const sendMessage = jest.fn();
    const chat = createSource({ sendMessage });
    const { result } = renderHook(() =>
      useYunaPanelProps({ chat, native: createNative({ currentThreadModelId: '' }) }),
    );

    expect(result.current.defaultModel).toBe('model-1');
    act(() => composerSegmentsStore.forScope(result.current.composerScope).setMain([{ id: 's1', kind: 'text', text: '你好' }]));
    act(() => result.current.sharedComposerProps.onSend?.());
    expect(sendMessage).toHaveBeenCalledWith('你好', 'model-1');
  });

  it('嵌入输入区开启面板内 Composer 浮层能力', () => {
    // info 嵌入面板由 useYunaComposerProps 开启 +/@/斜杠/URL 浮层（IDE 不传该标记）
    const { result } = renderHook(() => useYunaPanelProps({ chat: createSource() }));
    expect(result.current.sharedComposerProps.composerOverlaysEnabled).toBe(true);
  });

  it('无可用模型时仍可发送，且请求不含 modelId', () => {
    // info 无模型空态：发送不阻断，交由旧内核取默认账户
    mockModelBridgeState.modelPickerItems = [];
    mockModelBridgeState.defaultModel = '';
    mockModelBridgeState.selectedModelLabel = '';
    mockModelBridgeState.hasUsableModel = false;
    const sendMessage = jest.fn();
    const chat = createSource({ sendMessage });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));
    act(() => composerSegmentsStore.forScope(result.current.composerScope).setMain([{ id: 's1', kind: 'text', text: '你好' }]));

    expect(result.current.composerSendReady).toBe(true);
    expect(result.current.sharedComposerProps.composerPlaceholder).toContain('modelPicker.emptyHint');

    act(() => result.current.sharedComposerProps.onSend?.());
    expect(sendMessage).toHaveBeenCalledWith('你好');
  });

  it('设置加载失败时展示错误且不阻断发送', () => {
    // info 设置失败：错误进提示，发送仍走默认账户
    mockModelBridgeState.modelPickerItems = [];
    mockModelBridgeState.defaultModel = '';
    mockModelBridgeState.selectedModelLabel = '';
    mockModelBridgeState.hasUsableModel = false;
    mockModelBridgeState.error = 'settings-down';
    const sendMessage = jest.fn();
    const chat = createSource({ sendMessage });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));
    expect(result.current.sharedComposerProps.composerPlaceholder).toContain('settings-down');

    act(() => composerSegmentsStore.forScope(result.current.composerScope).setMain([{ id: 's1', kind: 'text', text: '你好' }]));
    act(() => result.current.sharedComposerProps.onSend?.());
    expect(sendMessage).toHaveBeenCalledWith('你好');
  });

  it('无模型时重试发送同样不携带 modelId', () => {
    // info 无模型重试：降级重发走默认账户
    mockModelBridgeState.modelPickerItems = [];
    mockModelBridgeState.defaultModel = '';
    mockModelBridgeState.selectedModelLabel = '';
    mockModelBridgeState.hasUsableModel = false;
    const sendMessage = jest.fn();
    const chat = createSource({
      messages: [
        { id: 'u1', role: 'user', content: '问题' },
        { id: 'a1', role: 'assistant', content: '' },
      ],
      errorMessage: '服务不可用',
      sendMessage,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));
    act(() => result.current.onRetryFailedAssistant?.(1));
    expect(sendMessage).toHaveBeenCalledWith('问题');
  });

  it('审批卡按钮回调直达旧内核 approve/deny/alwaysAllow', () => {
    // info 旧内核审批回调
    const approveApproval = jest.fn();
    const denyApproval = jest.fn();
    const alwaysAllowApproval = jest.fn();
    const chat = createSource({
      pendingApprovals: [
        { approvalId: 'a1', toolName: 'Bash', toolArgs: { command: 'git status' } },
      ],
      approveApproval,
      denyApproval,
      alwaysAllowApproval,
    });

    render(<ApprovalHarness chat={chat} />);

    expect(screen.getByTestId('approval-id')).toHaveTextContent('a1');
    fireEvent.click(screen.getByText('allow'));
    expect(approveApproval).toHaveBeenCalledWith('a1');
    fireEvent.click(screen.getByText('deny'));
    expect(denyApproval).toHaveBeenCalledWith('a1');
    fireEvent.click(screen.getByText('always'));
    expect(alwaysAllowApproval).toHaveBeenCalledWith('a1');
  });

  it('composerLocked 期间禁止输入区发送，解锁后恢复', () => {
    // info 快捷指令建会期间锁输入区，避免并发建会
    const sendMessage = jest.fn();
    const chat = createSource({ sendMessage });
    const { result, rerender } = renderHook(
      ({ locked }: { locked: boolean }) => useYunaPanelProps({ chat, composerLocked: locked }),
      { initialProps: { locked: true } },
    );

    act(() => composerSegmentsStore.forScope(result.current.composerScope).setMain([{ id: 's1', kind: 'text', text: '你好' }]));
    expect(result.current.composerSendReady).toBe(false);
    act(() => result.current.sharedComposerProps.onSend?.());
    expect(sendMessage).not.toHaveBeenCalled();

    rerender({ locked: false });
    expect(result.current.composerSendReady).toBe(true);
    act(() => result.current.sharedComposerProps.onSend?.());
    expect(sendMessage).toHaveBeenCalledWith('你好', 'model-1');
  });

  it('native 运行态优先：直接消费 yuna 消息/等待态/审批，不投影旧内核', () => {
    // info 旧内核错误源（native 存在时不应参与投影）
    const chat = createSource({
      messages: [{ id: 'legacy', role: 'assistant', content: '' }],
      errorMessage: '旧内核错误',
      isStreaming: true,
    });
    // info 原生运行态
    const native: YunaPanelNativeRuntime = {
      persistedMessages: [{ role: 'user', content: '原生消息' }],
      messagesThreadId: 'thread-native',
      currentId: 'thread-native',
      awaitingReply: true,
      lastTurnUsage: null,
      thoughtSecondsByThread: { 'thread-native': 3 },
      streamStartedAtRef: { current: null },
      firstTokenAtRef: { current: null },
      toolApprovalRequest: { approvalId: 'native-a1', toolName: 'Bash' },
      respondToolApproval: jest.fn(),
      onRetryFailedAssistant: jest.fn(),
    };

    const { result } = renderHook(() => useYunaPanelProps({ chat, native }));

    // info 原生消息与等待态直连面板
    expect(result.current.persistedMessages).toEqual([{ role: 'user', content: '原生消息' }]);
    expect(result.current.messagesThreadId).toBe('thread-native');
    expect(result.current.currentId).toBe('thread-native');
    expect(result.current.awaitingReply).toBe(true);
    expect(result.current.hasConversation).toBe(true);
    // info 原生审批卡优先，不回落旧内核 pendingApprovals
    expect(result.current.toolApprovalRequest?.approvalId).toBe('native-a1');
  });

  it('composerMode 取自原生运行态，模式切换回写 chat 源且 plan/team 标记禁用', () => {
    // info 模式切换回写器
    const setComposerMode = jest.fn();
    const chat = createSource({ composerMode: 'debug', setComposerMode });
    // info 原生运行态（模式与对话源同口径）
    const native: YunaPanelNativeRuntime = {
      persistedMessages: [],
      messagesThreadId: 'thread-native',
      currentId: 'thread-native',
      awaitingReply: false,
      lastTurnUsage: null,
      thoughtSecondsByThread: {},
      streamStartedAtRef: { current: null },
      firstTokenAtRef: { current: null },
      toolApprovalRequest: null,
      respondToolApproval: jest.fn(),
      composerMode: 'debug',
    };

    const { result } = renderHook(() => useYunaPanelProps({ chat, native }));

    // info 面板模式芯片与浮层高亮使用同一模式
    expect(result.current.composerMode).toBe('debug');
    expect(result.current.sharedComposerProps.composerMode).toBe('debug');
    expect(result.current.composerOverlays).toMatchObject({
      enabled: true,
      disabledModes: ['plan', 'team'],
    });

    act(() => result.current.composerOverlays?.onSelectMode?.('ask'));
    expect(setComposerMode).toHaveBeenCalledWith('ask');
  });

  it('onChatPanelDropFiles 接线真实附件落盘并追加片段（无 workspace 也可用）', async () => {
    // info 真实附件落盘通道
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'workspace:saveAttachment') {
        return { ok: true, relPath: '.yuna/ide-attachments/9-drop.md' };
      }
      return undefined;
    });
    (window as unknown as { yunaShell: unknown }).yunaShell = {
      invoke,
      subscribeChat: () => () => undefined,
    };

    const { result } = renderHook(() => useYunaPanelProps({ chat: createSource() }));

    await act(async () => {
      await result.current.onChatPanelDropFiles([
        new File(['demo'], 'drop.md', { type: 'text/markdown' }),
      ]);
    });

    expect(invoke).toHaveBeenCalledWith(
      'workspace:saveAttachment',
      expect.objectContaining({ fileName: 'drop.md' }),
    );
    expect(composerSegmentsStore.forScope(result.current.composerScope).getMain()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'file', path: '.yuna/ide-attachments/9-drop.md' }),
      ]),
    );

    delete (window as unknown as { yunaShell?: unknown }).yunaShell;
  });

  it('imageUploadSupported 由宿主传入并透传到输入区（缺省不允许发图）', () => {
    // info 视觉模型能力
    const { result, rerender } = renderHook(
      ({ vision }: { vision?: boolean }) =>
        useYunaPanelProps({ chat: createSource(), imageUploadSupported: vision }),
      { initialProps: { vision: undefined as boolean | undefined } },
    );

    expect(result.current.sharedComposerProps.imageUploadSupported).toBe(false);

    rerender({ vision: true });
    expect(result.current.sharedComposerProps.imageUploadSupported).toBe(true);
  });
});
