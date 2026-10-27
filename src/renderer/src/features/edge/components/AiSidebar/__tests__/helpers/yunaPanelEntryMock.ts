// info yunaPanelEntryMock — 测试用 panelEntry 最小契约（避开 import.meta.env 与 worker 闭包）
import type { ReactNode } from 'react';
import * as modelCatalogMock from '../../../../../ai/yunaPanel/__tests__/helpers/modelCatalogMock';

// info 生成 panelEntry 模块桩
export function createYunaPanelEntryMock(
  ReactActual: typeof import('react'),
): Record<string, unknown> {
  // info 面板桩：暴露关键 props 为 data 属性，并渲染头部、输入前缀、消息上方插槽
  const MockAgentChatPanel = (props: {
    headerExtra?: ReactNode;
    senderPrefix?: ReactNode;
    aboveMessages?: ReactNode;
    persistedMessages?: ReadonlyArray<unknown>;
    awaitingReply?: boolean;
    hasConversation?: boolean;
    toolApprovalRequest?: { approvalId: string } | null;
    respondToolApproval?: (approved: boolean) => void;
  }) =>
    ReactActual.createElement(
      'div',
      {
        'data-testid': 'agent-chat-panel',
        'data-messages': String(props.persistedMessages?.length ?? 0),
        'data-awaiting': String(props.awaitingReply === true),
        'data-has-prefix': String(props.senderPrefix !== undefined && props.senderPrefix !== null),
        'data-has-conversation': String(props.hasConversation === true),
        'data-bubbles': String(
          (props.persistedMessages?.length ?? 0) + (props.awaitingReply === true ? 1 : 0),
        ),
        'data-approval': props.toolApprovalRequest?.approvalId ?? '',
      },
      ReactActual.createElement('div', { 'data-testid': 'slot-header' }, props.headerExtra),
      ReactActual.createElement('div', { 'data-testid': 'slot-prefix' }, props.senderPrefix),
      ReactActual.createElement('div', { 'data-testid': 'slot-above' }, props.aboveMessages),
      ReactActual.createElement(
        'button',
        { type: 'button', onClick: () => props.respondToolApproval?.(true) },
        '批准工具',
      ),
    );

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
  };
  // info 翻译函数：未知 key 原样返回
  const translate = (key: string): string => TRANSLATIONS[key] ?? key;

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
    AppShellProviders: ({ children }: { children?: ReactNode }) => children,
    useSettings: () => ({ openSettingsPage: () => undefined }),
    useWorkspaceManager: () => ({ workspace: null }),
    segmentsToWireText: (segments: ReadonlyArray<{ kind: string; text?: string }>) =>
      segments.map((segment) => (segment.kind === 'text' ? segment.text ?? '' : '')).join(''),
    defaultAppearanceSettingsForScheme: () => ({}),
    useMessagesScroll: () => ({
      messagesViewportRef: { current: null },
      messagesTrackRef: { current: null },
      showScrollToBottomButton: false,
      onMessagesScroll: () => undefined,
      scrollMessagesToBottom: () => undefined,
      scheduleMessagesScrollToBottom: () => undefined,
    }),
  };
}
