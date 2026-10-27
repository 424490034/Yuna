// info EdgeChatPanel 集成测试：Redux 当前标签页接线与容器透传
import React from 'react';
import { render, screen } from '@testing-library/react';
import { EdgeChatPanel } from '../EdgeChatPanel';

// info Redux 标签页状态桩
const mockReduxState: {
  apps: { edge: { tabs: Array<Record<string, unknown>>; activeTabId: string | null } };
} = { apps: { edge: { tabs: [], activeTabId: null } } };

jest.mock('react-redux', () => ({
  useSelector: (selector: (state: unknown) => unknown) => selector(mockReduxState),
}));

jest.mock('../adapters/EdgePanel', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { createEdgePanelMock } = jest.requireActual<
    typeof import('./helpers/edgeChatPanelMocks')
  >('./helpers/edgeChatPanelMocks');
  return createEdgePanelMock(ReactActual);
});

// info 构造侧栏 Props（保留旧调用方签名）
function createProps(): React.ComponentProps<typeof EdgeChatPanel> {
  return {
    conversationSessions: {} as React.ComponentProps<typeof EdgeChatPanel>['conversationSessions'],
    sendExtraBody: { edgeParams: { tabId: 'tab-1' } },
    selectedElement: null,
    isElementSelectionSupported: false,
    onClearElement: jest.fn(),
    selectionMode: 'idle',
    onStartElementSelection: jest.fn(),
    onCancelElementSelection: jest.fn(),
    className: 'edge-ai-sidebar',
    title: 'Edge AI 助手',
  };
}

describe('EdgeChatPanel', () => {
  beforeEach(() => {
    mockReduxState.apps.edge = {
      tabs: [
        {
          id: 'tab-1',
          title: '页面一',
          url: 'https://example.com/a',
          isLoading: false,
          canGoBack: false,
          canGoForward: false,
          createdAt: 0,
          isActive: true,
        },
      ],
      activeTabId: 'tab-1',
    };
  });

  it('从 Redux 当前标签页生成 tabInfo 并传给面板容器', () => {
    render(<EdgeChatPanel {...createProps()} />);

    const panel = screen.getByTestId('edge-panel');
    expect(panel).toHaveAttribute('data-tab-url', 'https://example.com/a');
    expect(panel).toHaveAttribute('data-tab-title', '页面一');
    expect(panel).toHaveAttribute('data-title', 'Edge AI 助手');
    expect(panel).toHaveAttribute('data-class-name', 'edge-ai-sidebar');
  });

  it('无激活标签页时传递空上下文', () => {
    mockReduxState.apps.edge = { tabs: [], activeTabId: null };

    render(<EdgeChatPanel {...createProps()} />);

    expect(screen.getByTestId('edge-panel')).toHaveAttribute('data-tab-url', '');
  });
});
