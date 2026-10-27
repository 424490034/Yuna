import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { YunaPanelChatSource } from '../../../../ai/yunaPanel/types';
import { WallpaperPanel } from '../adapters/WallpaperPanel';
import {
  createWallpaperRegenerateFrom,
  createWallpaperSendMessage,
  WallpaperAiDrawer,
} from '..';
import {
  resetYunaModelBridgeForTests,
  setYunaModelBridgeSelectionForTests,
} from '../../../../ai/yunaPanel/__tests__/helpers/modelBridgeTestUtils';

// info panelEntry 完整闭包依赖 import.meta.env 与 worker 动态导入，ts-jest 无法加载，此处以最小契约替代
jest.mock('../../../../../../packages/ide/src/features/yuna/panelEntry', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  // info 模型目录纯函数桩：满足面板模型桥的模块级依赖
  const modelCatalogMock = jest.requireActual<
    typeof import('../../../../ai/yunaPanel/__tests__/helpers/modelCatalogMock')
  >('../../../../ai/yunaPanel/__tests__/helpers/modelCatalogMock');
  // info 以具名导出整体并入 panelEntry 契约
  // info 面板桩：把关键 props 暴露为 data 属性，并渲染四类插槽
  const MockAgentChatPanel = (props: {
    headerExtra?: import('react').ReactNode;
    senderPrefix?: import('react').ReactNode;
    aboveMessages?: import('react').ReactNode;
    persistedMessages?: ReadonlyArray<unknown>;
    awaitingReply?: boolean;
    toolApprovalRequest?: { approvalId?: string } | null;
  }) =>
    ReactActual.createElement(
      'div',
      {
        'data-testid': 'agent-chat-panel',
        'data-messages': String(props.persistedMessages?.length ?? 0),
        'data-awaiting': String(props.awaitingReply === true),
        'data-approval': props.toolApprovalRequest?.approvalId ?? '',
        // info 模拟面板渲染规则：awaitingReply 且无实时文本时会追加一条空 assistant
        'data-bubbles': String(
          (props.persistedMessages?.length ?? 0) + (props.awaitingReply === true ? 1 : 0),
        ),
      },
      ReactActual.createElement('div', { 'data-testid': 'slot-header' }, props.headerExtra),
      ReactActual.createElement('div', { 'data-testid': 'slot-prefix' }, props.senderPrefix),
      ReactActual.createElement('div', { 'data-testid': 'slot-above' }, props.aboveMessages),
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
        { value: { t: (key: string) => key, locale: 'zh-CN', setLocale: () => undefined } },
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
    AppShellProviders: ({ children }: { children?: import('react').ReactNode }) => children,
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
});

// info antd Select 桩：避免弹层/虚拟列表在 jsdom 留下未释放句柄
jest.mock('antd', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    Select: (props: {
      value?: string;
      options?: ReadonlyArray<{ label: string; value: string }>;
      loading?: boolean;
      disabled?: boolean;
      onChange?: (value: string) => void | Promise<void>;
      'aria-label'?: string;
    }) =>
      ReactActual.createElement(
        'select',
        {
          'data-testid': 'session-select',
          'data-loading': String(props.loading === true),
          'aria-label': props['aria-label'],
          value: props.value ?? '',
          disabled: props.disabled,
          onChange: (event: { target: { value: string } }) => {
            void props.onChange?.(event.target.value);
          },
        },
        (props.options ?? []).map((option) =>
          ReactActual.createElement(
            'option',
            { key: option.value, value: option.value },
            option.label,
          ),
        ),
      ),
  };
});

// info 抽屉壳桩：暴露透传 props，验证壳参数未被改写
jest.mock('../../../../../components/ai/shared/ResizableAiDrawer', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    ResizableAiDrawer: (props: {
      storageKey: string;
      visible: boolean;
      featureLabel: string;
      children?: import('react').ReactNode;
    }) =>
      ReactActual.createElement(
        'div',
        {
          'data-testid': 'drawer-shell',
          'data-storage-key': props.storageKey,
          'data-visible': String(props.visible),
          'data-feature-label': props.featureLabel,
        },
        props.children,
      ),
  };
});

// info 构造真实形态的对话源
function createSource(overrides: Partial<YunaPanelChatSource> = {}): YunaPanelChatSource {
  return {
    messages: [],
    isStreaming: false,
    sendMessage: jest.fn(),
    stopGeneration: jest.fn(),
    activeSessionId: 'session-1',
    createSession: jest.fn(),
    sessions: [{ id: 'session-1', title: '会话一' }],
    ...overrides,
  };
}

beforeEach(() => {
  resetYunaModelBridgeForTests();
});

describe('WallpaperPanel', () => {
  it('渲染 yuna 作用域、面板、壁纸标题与快捷指令', () => {
    const { container } = render(
      <WallpaperPanel chat={createSource()} visible onClose={jest.fn()} />,
    );

    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    expect(screen.getByText('壁纸 AI 助手')).toBeInTheDocument();
    expect(screen.getByText('📁 批量添加壁纸')).toBeInTheDocument();
  });

  it('生成中不追加空 assistant 气泡，并保留进度文案', () => {
    render(
      <WallpaperPanel
        chat={createSource({
          messages: [{ id: 'm1', role: 'user', content: '你好' }],
          isStreaming: true,
        })}
        visible
      />,
    );

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-awaiting', 'false');
    expect(panel).toHaveAttribute('data-bubbles', '1');
    expect(screen.getByText('生成中…')).toBeInTheDocument();
    // info 有对话时不展示欢迎快捷指令
    expect(screen.queryByText('📁 批量添加壁纸')).toBeNull();
  });

  it('快捷指令发送期间禁止重复点击，完成后恢复', async () => {
    let resolveSend: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSend = resolve;
    });
    const sendMessage = jest.fn(() => pending);
    const source = createSource({ sendMessage });

    render(<WallpaperPanel chat={source} visible />);

    fireEvent.click(screen.getByText('📁 批量添加壁纸'));
    fireEvent.click(screen.getByText('📁 批量添加壁纸'));

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith('帮我添加这个文件夹里的所有视频作为壁纸');
    expect(screen.getByTestId('quick-actions-guard')).toHaveAttribute('aria-busy', 'true');

    resolveSend();
    await waitFor(() =>
      expect(screen.getByTestId('quick-actions-guard')).toHaveAttribute('aria-busy', 'false'),
    );
  });

  it('快捷指令按当前选中模型透传 modelId', async () => {
    setYunaModelBridgeSelectionForTests('model-w');
    const sendMessage = jest.fn();
    render(<WallpaperPanel chat={createSource({ sendMessage })} visible />);

    await act(async () => {
      fireEvent.click(screen.getByText('📁 批量添加壁纸'));
    });

    expect(sendMessage).toHaveBeenCalledWith(
      '帮我添加这个文件夹里的所有视频作为壁纸',
      'model-w',
    );
  });

  it('新建会话在后端调用期间展示 loading 并禁用', async () => {
    let resolveCreate: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveCreate = resolve;
    });
    const createSession = jest.fn(() => pending);

    render(<WallpaperPanel chat={createSource({ createSession })} visible />);

    fireEvent.click(screen.getByText('新建会话'));
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText('创建中…')).toBeDisabled();

    resolveCreate();
    await waitFor(() => expect(screen.getByText('新建会话')).toBeInTheDocument());
  });
});

describe('WallpaperAiDrawer', () => {
  it('继续使用既有宽度 key，并向面板透传可见性与关闭回调', () => {
    const onClose = jest.fn();
    const { container } = render(
      <WallpaperAiDrawer
        visible
        chat={
          createSource() as unknown as import('../../../../../components/ai/shared/hooks/useAiChat').UseAiChatResult
        }
        conversationSessions={
          {
            activeSessionId: 'session-1',
            createNew: async () => undefined,
            list: [],
            loading: false,
            select: async () => undefined,
          } as unknown as import('../hooks/useWallpaperConversationSessions').WallpaperConversationSessions
        }
        onClose={onClose}
      />,
    );

    const shell = screen.getByTestId('drawer-shell');
    expect(shell).toHaveAttribute('data-storage-key', 'wallpaper-ai-drawer-width');
    expect(shell).toHaveAttribute('data-visible', 'true');
    expect(shell).toHaveAttribute('data-feature-label', 'WallpaperAiDrawer');

    // info 面板已挂载在壳内，且关闭回调可回传
    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    fireEvent.click(screen.getByLabelText('关闭 AI 助手'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('待审批工具经适配器映射为面板审批卡 props', () => {
    // info 带待审批项的旧内核对话源
    const chat = {
      ...createSource(),
      pendingApprovals: [
        { approvalId: 'a1', toolName: 'Bash', toolArgs: { command: 'ls' } },
      ],
    };

    render(
      <WallpaperAiDrawer
        visible
        chat={
          chat as unknown as import('../../../../../components/ai/shared/hooks/useAiChat').UseAiChatResult
        }
        conversationSessions={
          {
            activeSessionId: 'session-1',
            createNew: async () => undefined,
            list: [],
            loading: false,
            select: async () => undefined,
          } as unknown as import('../hooks/useWallpaperConversationSessions').WallpaperConversationSessions
        }
      />,
    );

    expect(screen.getByTestId('agent-chat-panel')).toHaveAttribute('data-approval', 'a1');
  });
});

describe('createWallpaperSendMessage', () => {
  it('有自定义发送时透传模型 id 到首问建会包装', async () => {
    const rawSendMessage = jest.fn();
    const customSendMessage = jest.fn();
    const sendMessage = createWallpaperSendMessage(rawSendMessage, customSendMessage);

    await sendMessage('带模型发送', 'model-w');

    expect(customSendMessage).toHaveBeenCalledWith('带模型发送', 'model-w');
    expect(rawSendMessage).not.toHaveBeenCalled();
  });

  it('无自定义发送时透传模型 id 到旧内核真实发送', async () => {
    const rawSendMessage = jest.fn();
    const sendMessage = createWallpaperSendMessage(rawSendMessage);

    await sendMessage('带模型发送', 'model-w');

    expect(rawSendMessage).toHaveBeenCalledWith('带模型发送', 'model-w');
  });

  it('锚点重试透传模型 id 到旧内核', () => {
    const regenerateFrom = jest.fn();
    const wrapped = createWallpaperRegenerateFrom(regenerateFrom);

    wrapped?.('u1', 'model-r');

    expect(regenerateFrom).toHaveBeenCalledWith('u1', 'model-r');
  });
});
