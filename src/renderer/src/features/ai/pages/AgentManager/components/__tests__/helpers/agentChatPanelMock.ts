// info panelEntry mock 工厂：仅暴露本页消费的最小契约
import * as modelCatalogMock from '../../../../../yunaPanel/__tests__/helpers/modelCatalogMock';

// info 生成 panelEntry 模块桩
export function createPanelEntryMock(): Record<string, unknown> {
  // info 取真实 React，保持 hooks 与 JSX 运行时一致
  const ReactActual = jest.requireActual<typeof import('react')>('react');

  // info 面板桩：暴露线程与消息数量，并渲染头部 / 上方提示插槽
  const MockAgentChatPanel = (props: {
    headerExtra?: import('react').ReactNode;
    aboveMessages?: import('react').ReactNode;
    persistedMessages?: ReadonlyArray<{ content?: string }>;
    messagesThreadId?: string | null;
  }) =>
    ReactActual.createElement(
      'div',
      {
        'data-testid': 'agent-chat-panel',
        'data-thread': props.messagesThreadId ?? '',
        'data-messages': String(props.persistedMessages?.length ?? 0),
      },
      ReactActual.createElement(
        'div',
        { 'data-testid': 'slot-header' },
        props.headerExtra,
      ),
      ReactActual.createElement(
        'div',
        { 'data-testid': 'slot-above' },
        props.aboveMessages,
      ),
      ReactActual.createElement(
        'div',
        { 'data-testid': 'slot-messages' },
        (props.persistedMessages ?? [])
          .map((message) => message.content ?? '')
          .join('|'),
      ),
    );

  // info 最小 I18n 上下文：提供 t / locale / setLocale
  const MockI18nContext = ReactActual.createContext<null | {
    t: (key: string) => string;
    locale: string;
    setLocale: (locale: string) => void;
  }>(null);

  return {
    ...modelCatalogMock,
    I18nProvider: ({ children }: { children?: import('react').ReactNode }) =>
      ReactActual.createElement(
        MockI18nContext.Provider,
        {
          value: {
            t: (key: string) => key,
            locale: 'zh-CN',
            setLocale: () => undefined,
          },
        },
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
    AppShellProviders: ({
      children,
    }: {
      children?: import('react').ReactNode;
    }) => children,
    useSettings: () => ({ openSettingsPage: () => undefined }),
    useWorkspaceManager: () => ({ workspace: null }),
    segmentsToWireText: (
      segments: ReadonlyArray<{ kind: string; text?: string }>,
    ) =>
      segments
        .map((segment) => (segment.kind === 'text' ? segment.text ?? '' : ''))
        .join(''),
    defaultAppearanceSettingsForScheme: () => ({}),
    // info 附件 hook 桩：智能体面板用例不触发附件落盘流程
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
  };
}
