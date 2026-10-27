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
  persistedMessages?: ReadonlyArray<unknown>;
  // info 是否等待输出
  awaitingReply?: boolean;
  // info 消息所属线程
  messagesThreadId?: string | null;
  // info 是否存在对话
  hasConversation?: boolean;
  // info 审批卡
  toolApprovalRequest?: { approvalId: string } | null;
  // info 审批回写
  respondToolApproval?: (allow: boolean) => void;
}) {
  return React.createElement(
    'div',
    {
      'data-testid': 'agent-chat-panel',
      'data-messages': String(props.persistedMessages?.length ?? 0),
      'data-awaiting': String(props.awaitingReply === true),
      'data-thread': props.messagesThreadId ?? '',
      'data-has-conversation': String(props.hasConversation === true),
      'data-approval': props.toolApprovalRequest?.approvalId ?? '',
    },
    React.createElement('div', { 'data-testid': 'slot-header' }, props.headerExtra),
    React.createElement('div', { 'data-testid': 'slot-prefix' }, props.senderPrefix),
    React.createElement('div', { 'data-testid': 'slot-above' }, props.aboveMessages),
    React.createElement(
      'button',
      { type: 'button', onClick: () => props.respondToolApproval?.(true) },
      'approve',
    ),
  );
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
  // info 消息滚动桩
  useMessagesScroll: () => ({
    messagesViewportRef: { current: null },
    messagesTrackRef: { current: null },
    showScrollToBottomButton: false,
    onMessagesScroll: () => undefined,
    scrollMessagesToBottom: () => undefined,
    scheduleMessagesScrollToBottom: () => undefined,
  }),
};
