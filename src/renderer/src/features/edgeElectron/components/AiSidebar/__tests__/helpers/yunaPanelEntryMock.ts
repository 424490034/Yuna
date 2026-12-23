// info yunaPanelEntryMock — 测试用 panelEntry 最小契约（避开 import.meta.env 与 worker 闭包）
import type { ReactNode } from 'react';
import * as modelCatalogMock from '../../../../../ai/yunaPanel/__tests__/helpers/modelCatalogMock';

// info 真实消息片段转换（面板内联编辑重发入口复用）
const composerSegmentsUtils = jest.requireActual<{
  userMessageToSegments: (content: string) => Array<{ id: string; kind: string; text?: string }>;
}>('../../../../../../../packages/agent-chat/src/utils/composerSegments');
// info 真实 parts 还原器（保留文件/图片片段）
const messagePartsUtils = jest.requireActual<{
  partsToSegments: (parts: ReadonlyArray<{ kind: string }>) => Array<{ id: string; kind: string }>;
}>('../../../../../../../packages/agent-chat/src/utils/messageParts');

// info 真实输入片段 store（嵌入面板根组件改由外部 store 持有片段）
const composerStore = jest.requireActual<
  typeof import('../../../../../../../packages/agent-chat/src/utils/composerStore')
>('../../../../../../../packages/agent-chat/src/utils/composerStore');

// info 生成 panelEntry 模块桩
export function createYunaPanelEntryMock(
  ReactActual: typeof import('react'),
): Record<string, unknown> {
  // info 面板桩：暴露关键 props 为 data 属性，并渲染头部、输入前缀、消息上方插槽
  const MockAgentChatPanel = (props: {
    headerExtra?: ReactNode;
    senderPrefix?: ReactNode;
    aboveMessages?: ReactNode;
    persistedMessages?: ReadonlyArray<{ role?: string; status?: string }>;
    awaitingReply?: boolean;
    hasConversation?: boolean;
    toolApprovalRequest?: { approvalId: string } | null;
    respondToolApproval?: (approved: boolean) => void;
    onRetryFailedAssistant?: (assistantMessageIndex: number) => void;
    // info 输入是否可发送（锁定态为 false）
    canSendComposer?: boolean;
    // info 写入输入片段（测试锁定态用）
    setComposerSegments?: (segments: Array<{ id: string; kind: 'text'; text: string }>) => void;
    // info 输入区共享动作（发送）
    sharedComposerProps?: { onSend?: () => void };
  }) => {
    // info 消息列表（用于统计失败轮）
    const messages = props.persistedMessages ?? [];
    // info 失败 assistant 数量
    const failedCount = messages.filter(
      (message) => message.role === 'assistant' && message.status === 'failed',
    ).length;
    // info 最后一条 assistant 下标（重试入口传入面板的锚点）
    const lastAssistantIndex = messages.reduce(
      (index, message, current) =>
        message.role === 'assistant' ? current : index,
      -1,
    );

    return ReactActual.createElement(
      'div',
      {
        'data-testid': 'agent-chat-panel',
        'data-messages': String(messages.length),
        'data-failed': String(failedCount),
        'data-awaiting': String(props.awaitingReply === true),
        'data-has-prefix': String(props.senderPrefix !== undefined && props.senderPrefix !== null),
        'data-has-conversation': String(props.hasConversation === true),
        'data-bubbles': String(
          messages.length + (props.awaitingReply === true ? 1 : 0),
        ),
        'data-approval': props.toolApprovalRequest?.approvalId ?? '',
        'data-can-send': String(props.canSendComposer === true),
      },
      ReactActual.createElement('div', { 'data-testid': 'slot-header' }, props.headerExtra),
      ReactActual.createElement('div', { 'data-testid': 'slot-prefix' }, props.senderPrefix),
      ReactActual.createElement('div', { 'data-testid': 'slot-above' }, props.aboveMessages),
      ReactActual.createElement(
        'button',
        { type: 'button', onClick: () => props.respondToolApproval?.(true) },
        '批准工具',
      ),
      ReactActual.createElement(
        'button',
        {
          type: 'button',
          onClick: () => props.onRetryFailedAssistant?.(lastAssistantIndex),
        },
        'retry',
      ),
      ReactActual.createElement(
        'button',
        {
          type: 'button',
          onClick: () =>
            props.setComposerSegments?.([{ id: 'seg-1', kind: 'text', text: '测试输入' }]),
        },
        'fill-composer',
      ),
      ReactActual.createElement(
        'button',
        { type: 'button', onClick: () => props.sharedComposerProps?.onSend?.() },
        'send-composer',
      ),
    );
  };

  // info 最小 I18n 上下文：提供 t / locale / setLocale
  const MockI18nContext = ReactActual.createContext<null | {
    t: (key: string) => string;
    locale: string;
    setLocale: (locale: string) => void;
  }>(null);

  // info 已知 key 的本地化文案（验证侧栏使用 Provider 翻译而非原始 key）
  const TRANSLATIONS: Record<string, string> = {
    'app.noModelSelected': '请选择模型后重试',
    'app.chatSendFailed': '无法开始对话，请重试。',
    'errors.chatInFlight': '当前会话正在生成，请稍候。',
    'common.close': '关闭',
  };
  // info 翻译函数：未知 key 原样返回
  const translate = (key: string): string => TRANSLATIONS[key] ?? key;

  // info 对话 Tab 栏桩：暴露线程数与当前线程，并渲染额外动作（关闭按钮）
  const MockEditorChatRail = (props: {
    threadsChrono: Array<{ id: string }>;
    currentId: string | null;
    extraActions?: ReactNode;
  }) =>
    ReactActual.createElement(
      'div',
      {
        'data-testid': 'editor-chat-rail',
        'data-threads': String(props.threadsChrono.length),
        'data-current': props.currentId ?? '',
      },
      props.extraActions,
    );

  // info 历史下拉线程行桩
  const MockAgentSidebarThreadItem = (props: { th: { id: string } }) =>
    ReactActual.createElement('div', { 'data-testid': 'thread-item' }, props.th.id);

  return {
    ...modelCatalogMock,
    I18nProvider: ({ children }: { children?: ReactNode }) =>
      ReactActual.createElement(
        MockI18nContext.Provider,
        { value: { t: translate, locale: 'zh-CN', setLocale: () => undefined } },
        children,
      ),
    useI18n: () => {
      const value = ReactActual.useContext(MockI18nContext);
      if (!value) {
        throw new Error('useI18n must be used within I18nProvider');
      }
      return value;
    },
    AgentChatPanel: MockAgentChatPanel,
    composerSegmentsActions: composerStore.composerSegmentsActions,
    composerSegmentsStore: composerStore.composerSegmentsStore,
    EditorChatRail: MockEditorChatRail,
    AgentSidebarThreadItem: MockAgentSidebarThreadItem,
    AppShellProviders: ({ children }: { children?: ReactNode }) => children,
    useSettings: () => ({ openSettingsPage: () => undefined }),
    useWorkspaceManager: () => ({ workspace: null }),
    segmentsToWireText: (segments: ReadonlyArray<{ kind: string; text?: string }>) =>
      segments.map((segment) => (segment.kind === 'text' ? segment.text ?? '' : '')).join(''),
    // info 内联编辑重发依赖的消息片段转换（走真实实现）
    userMessageToSegments: composerSegmentsUtils.userMessageToSegments,
    partsToSegments: messagePartsUtils.partsToSegments,
    defaultAppearanceSettingsForScheme: () => ({}),
    // info 附件 hook 桩：Edge 面板用例不触发附件落盘流程
    useComposerAttachments: () => ({
      persistComposerAttachments: async () => [],
      focusPreferredComposerInput: () => undefined,
      appendComposerFileReferences: () => undefined,
      onChatPanelDropFiles: async () => undefined,
      pickComposerImagesFromDialog: async () => undefined,
      insertComposerSkillInvocation: () => undefined,
      refreshComposerMcpMenuState: async () => undefined,
      toggleComposerMcpServerEnabled: async () => undefined,
    }),
    useMessagesScroll: () => ({
      messagesViewportRef: { current: null },
      messagesTrackRef: { current: null },
      showScrollToBottomButton: false,
      onMessagesScroll: () => undefined,
      scrollMessagesToBottom: () => undefined,
      scheduleMessagesScrollToBottom: () => undefined,
    }),
    // info 自动滚动偏好桩（嵌入式运行时经窗口共享状态读取）
    useChatAutoScrollEnabled: () => false,
    // info 会话渲染键桩
    buildConversationRenderKey: (threadId: string | null, mode: string) =>
      `${threadId ?? ''}:${mode}`,
    // info 模型桥接取数桩（无壳时安全空值）
    fetchOpenClawModelBridge: async () => null,
    // info 思考档位常量
    THINKING_EFFORT_IDS: {},
  };
}
