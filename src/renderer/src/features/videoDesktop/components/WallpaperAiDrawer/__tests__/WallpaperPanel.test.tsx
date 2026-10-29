// info 壁纸抽屉测试：yuna 嵌入会话驱动消息/审批/发送，对话 Tab 栏承接会话与关闭
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WallpaperPanel } from '../adapters/WallpaperPanel';
import { WallpaperAiDrawer } from '..';
import {
  resetYunaModelBridgeForTests,
  setYunaModelBridgeSelectionForTests,
} from '../../../../ai/yunaPanel/__tests__/helpers/modelBridgeTestUtils';
import { mockEmbeddedState, resetEmbeddedState } from './helpers/wallpaperPanelState';

// info 嵌入会话 hook 桩：记录输入参数并返回可替换状态
const mockUseYunaEmbeddedChat = jest.fn();

jest.mock('../../../../ai/yunaPanel/useYunaEmbeddedChat', () => ({
  useYunaEmbeddedChat: (params: unknown) => mockUseYunaEmbeddedChat(params),
}));

// info panelEntry 桩：闭包依赖 import.meta.env/worker，测试以等价最小契约替代
jest.mock('../../../../../../packages/ide/src/features/yuna/panelEntry', () => {
  // info 复用既有最小契约
  const base = jest.requireActual<{ terminalPanelEntryMock: Record<string, unknown> }>(
    '../../../../ai/yunaPanel/__tests__/helpers/terminalPanelEntryMock',
  ).terminalPanelEntryMock;
  // info 取真实 React 构造桩组件
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    ...base,
    // info 线程行桩
    AgentSidebarThreadItem: (props: { th: { id: string; title: string } }) =>
      ReactActual.createElement('div', { key: props.th.id }, props.th.title),
    // info 对话 Tab 栏桩：暴露线程/新建/附加动作
    EditorChatRail: (props: {
      currentId: string | null;
      threadsChrono: Array<{ id: string; title: string }>;
      onSelectThread: (id: string) => void | Promise<void>;
      onNewThread: () => void | Promise<void>;
      extraActions?: import('react').ReactNode;
    }) =>
      ReactActual.createElement(
        'div',
        {
          'data-testid': 'editor-chat-rail',
          'data-current-id': props.currentId ?? '',
          'data-thread-count': String(props.threadsChrono.length),
        },
        props.threadsChrono.map((thread) =>
          ReactActual.createElement(
            'button',
            {
              key: thread.id,
              type: 'button',
              onClick: () => void props.onSelectThread(thread.id),
            },
            thread.title,
          ),
        ),
        ReactActual.createElement(
          'button',
          { type: 'button', onClick: () => void props.onNewThread() },
          'new-thread',
        ),
        props.extraActions,
      ),
  };
});

// info 抽屉壳桩：暴露透传 props，验证壳参数未被改写
jest.mock('../../../../../components/ai/base/ResizableAiDrawer', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    ResizableAiDrawer: (props: {
      storageKey: string;
      visible: boolean;
      featureLabel: string;
      theme?: string;
      children?: import('react').ReactNode;
    }) =>
      ReactActual.createElement(
        'div',
        {
          'data-testid': 'drawer-shell',
          'data-storage-key': props.storageKey,
          'data-visible': String(props.visible),
          'data-feature-label': props.featureLabel,
          'data-theme': props.theme ?? '',
        },
        props.children,
      ),
  };
});

// info 重建可替换的嵌入会话状态
beforeEach(() => {
  resetYunaModelBridgeForTests();
  resetEmbeddedState();
  mockUseYunaEmbeddedChat.mockReset();
  mockUseYunaEmbeddedChat.mockReturnValue(mockEmbeddedState);
});

describe('WallpaperPanel', () => {
  it('渲染 yuna 作用域、对话 Tab 栏与快捷指令，并注入壁纸信封壳', () => {
    const { container } = render(<WallpaperPanel visible onClose={jest.fn()} />);

    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    expect(screen.getByTestId('editor-chat-rail')).toHaveAttribute('data-thread-count', '1');
    expect(screen.getByText('📁 批量添加壁纸')).toBeInTheDocument();
    // info 嵌入会话必须挂载壁纸 feature 信封装饰与壁纸面板文案标签
    expect(mockUseYunaEmbeddedChat).toHaveBeenCalledWith(
      expect.objectContaining({
        t: expect.any(Function),
        panelLabel: '壁纸面板',
        createEnvelopeShell: expect.any(Function),
      }),
    );
  });

  it('原生消息/等待态直连面板，有对话时隐藏快捷指令', () => {
    mockEmbeddedState.source.isStreaming = true;
    mockEmbeddedState.native.persistedMessages = [{ role: 'user', content: '你好' }];
    mockEmbeddedState.native.awaitingReply = true;

    render(<WallpaperPanel visible />);

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-awaiting', 'true');
    expect(panel).toHaveAttribute('data-thread', 't1');
    expect(screen.queryByTestId('quick-actions-guard')).toBeNull();
  });

  it('tool_approval_request 审批卡直连面板并回写', () => {
    mockEmbeddedState.native.toolApprovalRequest = { approvalId: 'a1', toolName: 'Bash' };

    render(<WallpaperPanel visible />);

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-approval', 'a1');

    fireEvent.click(screen.getByText('approve'));
    expect(mockEmbeddedState.native.respondToolApproval).toHaveBeenCalledWith(true);
  });

  it('快捷指令发送期间防重，并按当前模型透传 modelId', async () => {
    setYunaModelBridgeSelectionForTests('model-w');
    let resolveSend: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSend = resolve;
    });
    const sendMessage = jest.fn(() => pending);
    mockEmbeddedState.source.sendMessage = sendMessage;

    render(<WallpaperPanel visible />);

    fireEvent.click(screen.getByText('📁 批量添加壁纸'));
    fireEvent.click(screen.getByText('📁 批量添加壁纸'));

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(
      '帮我添加这个文件夹里的所有视频作为壁纸',
      'model-w',
    );
    expect(screen.getByTestId('quick-actions-guard')).toHaveAttribute('aria-busy', 'true');

    resolveSend();
    await waitFor(() =>
      expect(screen.getByTestId('quick-actions-guard')).toHaveAttribute('aria-busy', 'false'),
    );
  });

  it('失败轮次渲染错误消息并触发真实重试回调', () => {
    // info 失败轮次：用户提问 + 失败 assistant
    const onRetryFailedAssistant = jest.fn();
    mockEmbeddedState.native.persistedMessages = [
      { role: 'user', content: '帮我处理壁纸' },
      {
        role: 'assistant',
        content: '账户限流，请稍后重试',
        status: 'failed',
        error: { detail: '账户限流', retryable: true },
      },
    ];
    mockEmbeddedState.native.onRetryFailedAssistant = onRetryFailedAssistant;

    render(<WallpaperPanel visible />);

    // info 失败消息进入面板且带重试入口
    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '2');
    expect(panel).toHaveAttribute('data-failed', '1');

    fireEvent.click(screen.getByText('retry'));
    expect(onRetryFailedAssistant).toHaveBeenCalledWith(1);
  });

  it('尾部空白 assistant 不渲染空白气泡', () => {
    // info 尾部空白 assistant（无正文/思考/终态）
    mockEmbeddedState.native.persistedMessages = [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '' },
    ];

    render(<WallpaperPanel visible />);

    // info 空白 assistant 被投影过滤，仅保留用户消息
    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-failed', '0');
  });

  it('对话 Tab 栏切换/新建线程走 yuna threads 入口，关闭按钮由 Tab 栏提供', () => {
    const onClose = jest.fn();

    render(<WallpaperPanel visible onClose={onClose} />);

    const rail = screen.getByTestId('editor-chat-rail');
    expect(rail).toHaveAttribute('data-current-id', 't1');

    fireEvent.click(screen.getByText('会话一'));
    expect(mockEmbeddedState.threadsApi.selectThread).toHaveBeenCalledWith('t1');

    fireEvent.click(screen.getByText('new-thread'));
    expect(mockEmbeddedState.threadsApi.createThread).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText('common.close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('WallpaperAiDrawer', () => {
  it('仅透传可见性与关闭回调，并继续使用既有宽度 key', () => {
    const onClose = jest.fn();
    const { container } = render(<WallpaperAiDrawer visible onClose={onClose} />);

    const shell = screen.getByTestId('drawer-shell');
    expect(shell).toHaveAttribute('data-storage-key', 'wallpaper-ai-drawer-width');
    expect(shell).toHaveAttribute('data-visible', 'true');
    expect(shell).toHaveAttribute('data-feature-label', 'WallpaperAiDrawer');
    // info 壳主题来自主应用主题上下文（默认浅色）
    expect(shell).toHaveAttribute('data-theme', 'dark');

    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    fireEvent.click(screen.getByLabelText('common.close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
