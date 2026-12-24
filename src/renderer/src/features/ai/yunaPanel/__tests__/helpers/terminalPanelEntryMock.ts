// info 终端面板测试用 panelEntry 桩：最小 I18n/面板/壳契约
import React from 'react';
import type { ReactNode } from 'react';
import * as modelCatalogMock from './modelCatalogMock';

// info 面板桩：关键 props 暴露为 data 属性
function MockAgentChatPanel(props: {
  // info 头部插槽
  headerExtra?: ReactNode;
  // info 输入框前缀插槽
  senderPrefix?: ReactNode;
  // info 消息上方插槽
  aboveMessages?: ReactNode;
  // info 持久化消息
  persistedMessages?: ReadonlyArray<{ role?: string; status?: string }>;
  // info 是否等待输出
  awaitingReply?: boolean;
  // info 失败轮重试回调
  onRetryFailedAssistant?: (assistantMessageIndex: number) => void;
  // info 消息所属线程
  messagesThreadId?: string | null;
  // info 是否存在对话
  hasConversation?: boolean;
  // info 审批卡
  toolApprovalRequest?: { approvalId: string } | null;
  // info 审批回写
  respondToolApproval?: (allow: boolean) => void;
  // info 输入是否可发送（锁定态为 false）
  canSendComposer?: boolean;
  // info 写入输入片段（测试锁定态用）
  setComposerSegments?: (segments: Array<{ id: string; kind: 'text'; text: string }>) => void;
  // info 输入区共享动作（发送）
  sharedComposerProps?: { onSend?: () => void };
}) {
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

  return React.createElement(
    'div',
    {
      'data-testid': 'agent-chat-panel',
      'data-messages': String(messages.length),
      'data-failed': String(failedCount),
      'data-awaiting': String(props.awaitingReply === true),
      'data-thread': props.messagesThreadId ?? '',
      'data-has-conversation': String(props.hasConversation === true),
      'data-approval': props.toolApprovalRequest?.approvalId ?? '',
      'data-can-send': String(props.canSendComposer === true),
    },
    React.createElement('div', { 'data-testid': 'slot-header' }, props.headerExtra),
    React.createElement('div', { 'data-testid': 'slot-prefix' }, props.senderPrefix),
    React.createElement('div', { 'data-testid': 'slot-above' }, props.aboveMessages),
    React.createElement(
      'button',
      { type: 'button', onClick: () => props.respondToolApproval?.(true) },
      'approve',
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => props.onRetryFailedAssistant?.(lastAssistantIndex),
      },
      'retry',
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () =>
          props.setComposerSegments?.([{ id: 'seg-1', kind: 'text', text: '测试输入' }]),
      },
      'fill-composer',
    ),
    React.createElement(
      'button',
      { type: 'button', onClick: () => props.sharedComposerProps?.onSend?.() },
      'send-composer',
    ),
  );
}

// info 对话 Tab 栏桩：暴露线程数、附加动作与新建入口
function MockEditorChatRail(props: {
  // info 当前线程 id
  currentId?: string | null;
  // info 按时间倒序的线程列表
  threadsChrono?: ReadonlyArray<{ id: string }>;
  // info 新建线程
  onNewThread?: () => void | Promise<void>;
  // info 右侧附加动作（关闭按钮）
  extraActions?: ReactNode;
}) {
  return React.createElement(
    'div',
    {
      'data-testid': 'editor-chat-rail',
      'data-current': props.currentId ?? '',
      'data-threads': String(props.threadsChrono?.length ?? 0),
    },
    React.createElement(
      'button',
      {
        type: 'button',
        title: 'app.newAgent',
        onClick: () => {
          void props.onNewThread?.();
        },
      },
      'new-thread',
    ),
    props.extraActions,
  );
}

// info 线程行桩：历史下拉未展开时不参与渲染
function MockAgentSidebarThreadItem() {
  return null;
}

// info 最小 I18n 上下文桩
const MockI18nContext = React.createContext<null | {
  // info 翻译
  t: (key: string) => string;
  // info 语言
  locale: string;
  // info 切换语言
  setLocale: (locale: string) => void;
}>(null);

// info panelEntry 桩门面
export const terminalPanelEntryMock = {
  ...modelCatalogMock,
  // info I18n Provider
  I18nProvider: ({ children }: { children?: ReactNode }) =>
    React.createElement(
      MockI18nContext.Provider,
      { value: { t: (key: string) => key, locale: 'zh-CN', setLocale: () => undefined } },
      children,
    ),
  // info 读取 I18n 上下文
  useI18n: () => {
    const value = React.useContext(MockI18nContext);
    if (!value) {
      throw new Error('useI18n must be used within I18nProvider');
    }
    return value;
  },
  // info 面板组件
  AgentChatPanel: MockAgentChatPanel,
  // info 对话 Tab 栏
  EditorChatRail: MockEditorChatRail,
  // info 线程行
  AgentSidebarThreadItem: MockAgentSidebarThreadItem,
  // info 壳 Provider
  AppShellProviders: ({ children }: { children?: ReactNode }) => children,
  // info 设置读取桩
  useSettings: () => ({ openSettingsPage: () => undefined }),
  // info 工作区管理桩
  useWorkspaceManager: () => ({ workspace: null }),
  // info 平台壳安装桩
  installPlatformYunaShell: () => undefined,
  // info 片段转文本
  segmentsToWireText: (segments: ReadonlyArray<{ kind: string; text?: string }>) =>
    segments.map((segment) => (segment.kind === 'text' ? segment.text ?? '' : '')).join(''),
  // info 外观默认值
  defaultAppearanceSettingsForScheme: () => ({}),
  // info 附件 hook 桩：终端抽屉用例不触发附件落盘流程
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
  // info 消息滚动桩
  useMessagesScroll: () => ({
    messagesViewportRef: { current: null },
    messagesTrackRef: { current: null },
    showScrollToBottomButton: false,
    onMessagesScroll: () => undefined,
    scrollMessagesToBottom: () => undefined,
    scheduleMessagesScrollToBottom: () => undefined,
  }),
  // info 自动滚动偏好桩
  useChatAutoScrollEnabled: () => false,
  // info 会话渲染键桩
  buildConversationRenderKey: (threadId: string | null, mode: string) => `${threadId ?? ''}:${mode}`,
  // info 片段还原桩
  partsToSegments: () => [],
  // info 用户消息文本转片段桩
  userMessageToSegments: () => [],
  // info 输入片段内存 store：按作用域隔离的最小实现（发送/编辑重发用例需要）
  composerSegmentsStore: (() => {
    // 按作用域保存主片段与内联编辑片段
    const mainByScope = new Map<string, unknown[]>();
    const inlineByScope = new Map<string, unknown[]>();
    // 作用域操作集
    interface FakeScopedComposer {
      getMain: () => unknown[];
      setMain: (next: unknown[] | ((prev: unknown[]) => unknown[])) => void;
      getInline: () => unknown[];
      setInline: (next: unknown[]) => void;
      resetAll: () => void;
    }
    // 取或建作用域操作集
    const forScope = (scope: string): FakeScopedComposer => ({
      getMain: () => mainByScope.get(scope) ?? [],
      setMain: (next) => {
        const prev = mainByScope.get(scope) ?? [];
        mainByScope.set(scope, typeof next === 'function' ? (next as (p: unknown[]) => unknown[])(prev) : next);
      },
      getInline: () => inlineByScope.get(scope) ?? [],
      setInline: (next) => {
        inlineByScope.set(scope, next);
      },
      resetAll: () => {
        mainByScope.delete(scope);
        inlineByScope.delete(scope);
      },
    });
    return { forScope };
  })(),
  // info 模型目录默认模型归一化桩
  coerceDefaultModel: () => '',
  // info 模型启用集合合并桩
  mergeEnabledIdsWithAllModels: () => [],
  // info 模型范式判定桩
  paradigmForModelEntry: () => 'text',
  // info 模型桥接取数桩
  fetchOpenClawModelBridge: async () => null,
  // info 思考档位常量
  THINKING_EFFORT_IDS: {},
};
