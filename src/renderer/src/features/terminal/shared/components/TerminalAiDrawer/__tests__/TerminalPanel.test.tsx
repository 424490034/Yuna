import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { YunaPanelChatSource } from '../../../../../ai/yunaPanel/types';
import { TerminalPanel } from '../adapters/TerminalPanel';
import {
  resetYunaModelBridgeForTests,
  setYunaModelBridgeSelectionForTests,
} from '../../../../../ai/yunaPanel/__tests__/helpers/modelBridgeTestUtils';

/*
 * panelEntry 完整闭包含 import.meta.env 与 worker 动态导入，ts-jest（CJS）无法加载；
 * 此处以等价最小契约替代，仅保留本任务实际消费的导出。
 */
jest.mock('../../../../../../../packages/ide/src/features/yuna/panelEntry', () => {
  // 取真实 React，保持 hooks 与 JSX 运行时一致
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  // info 模型目录纯函数桩：满足面板模型桥的模块级依赖
  const modelCatalogMock = jest.requireActual<
    typeof import('../../../../../ai/yunaPanel/__tests__/helpers/modelCatalogMock')
  >('../../../../../ai/yunaPanel/__tests__/helpers/modelCatalogMock');
  // 面板桩：把关键 props 暴露为 data 属性，并渲染四类插槽
  const MockAgentChatPanel = (props: {
    headerExtra?: import('react').ReactNode;
    senderPrefix?: import('react').ReactNode;
    aboveMessages?: import('react').ReactNode;
    persistedMessages?: ReadonlyArray<unknown>;
    awaitingReply?: boolean;
    messagesThreadId?: string | null;
  }) =>
    ReactActual.createElement(
      'div',
      {
        'data-testid': 'agent-chat-panel',
        'data-messages': String(props.persistedMessages?.length ?? 0),
        'data-awaiting': String(props.awaitingReply === true),
        // info 模拟面板渲染规则：awaitingReply 且无实时文本时会追加一条空 assistant
        'data-bubbles': String(
          (props.persistedMessages?.length ?? 0) + (props.awaitingReply === true ? 1 : 0),
        ),
        'data-thread': props.messagesThreadId ?? '',
      },
      ReactActual.createElement('div', { 'data-testid': 'slot-header' }, props.headerExtra),
      ReactActual.createElement('div', { 'data-testid': 'slot-prefix' }, props.senderPrefix),
      ReactActual.createElement('div', { 'data-testid': 'slot-above' }, props.aboveMessages),
    );
  // 最小 I18n 上下文：提供 t / locale / setLocale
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

// antd Select 桩：避免弹层/虚拟列表在 jsdom 留下未释放句柄
jest.mock('antd', () => {
  // 取真实 React 构造受控 select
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
          'data-testid': props['aria-label'] === '切换会话' ? 'session-select' : 'mode-select',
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

// 构造真实形态的对话源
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

describe('TerminalPanel', () => {
  beforeEach(() => {
    resetYunaModelBridgeForTests();
  });

  it('渲染 yuna 作用域、面板、模式选择器与快捷指令', () => {
    const { container } = render(
      <TerminalPanel
        chat={createSource()}
        visible
        mode="resident"
        onClose={jest.fn()}
        terminalTitle="命令提示符"
      />,
    );

    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    expect(screen.getByTestId('mode-select')).toHaveValue('resident');
    expect(screen.getByText('📋 分析终端输出')).toBeInTheDocument();
    expect(screen.getByText('命令提示符 AI 助手')).toBeInTheDocument();
  });

  it('生成中不追加空 assistant 气泡，并保留进度文案', () => {
    render(
      <TerminalPanel
        chat={createSource({
          messages: [{ id: 'm1', role: 'user', content: '你好' }],
          isStreaming: true,
        })}
        visible
        mode="resident"
      />,
    );

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-awaiting', 'false');
    expect(panel).toHaveAttribute('data-bubbles', '1');
    expect(screen.getByText('生成中…')).toBeInTheDocument();
    // 有对话时不展示欢迎快捷指令
    expect(screen.queryByText('📋 分析终端输出')).toBeNull();
  });

  it('快捷指令发送期间禁止重复点击，完成后恢复', async () => {
    let resolveSend: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSend = resolve;
    });
    const sendMessage = jest.fn(() => pending);
    const source = createSource({ sendMessage });

    render(<TerminalPanel chat={source} visible mode="resident" />);

    fireEvent.click(screen.getByText('📋 分析终端输出'));
    fireEvent.click(screen.getByText('📋 分析终端输出'));

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith('分析当前终端输出的内容');
    expect(screen.getByTestId('quick-actions-guard')).toHaveAttribute('aria-busy', 'true');

    resolveSend();
    await waitFor(() =>
      expect(screen.getByTestId('quick-actions-guard')).toHaveAttribute('aria-busy', 'false'),
    );
  });

  it('快捷指令按当前选中模型透传 modelId', async () => {
    setYunaModelBridgeSelectionForTests('model-t');
    const sendMessage = jest.fn();
    const source = createSource({ sendMessage });

    render(<TerminalPanel chat={source} visible mode="resident" />);

    await act(async () => {
      fireEvent.click(screen.getByText('📋 分析终端输出'));
    });

    expect(sendMessage).toHaveBeenCalledWith('分析当前终端输出的内容', 'model-t');
  });
});
