// info 壁纸抽屉测试：yuna 嵌入会话驱动消息/审批/发送，壳与头部保持既有行为
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
jest.mock(
  '../../../../../../packages/ide/src/features/yuna/panelEntry',
  () =>
    jest.requireActual('../../../../ai/yunaPanel/__tests__/helpers/terminalPanelEntryMock')
      .terminalPanelEntryMock,
);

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

// info 重建可替换的对话数据源
beforeEach(() => {
  resetYunaModelBridgeForTests();
  resetEmbeddedState();
  mockUseYunaEmbeddedChat.mockReset();
  mockUseYunaEmbeddedChat.mockReturnValue(mockEmbeddedState);
});

describe('WallpaperPanel', () => {
  it('渲染 yuna 作用域、壁纸标题与快捷指令，并注入壁纸信封壳', () => {
    const { container } = render(<WallpaperPanel visible onClose={jest.fn()} />);

    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    expect(screen.getByText('壁纸 AI 助手')).toBeInTheDocument();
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

  it('新建/切换会话调用 yuna threads 入口', async () => {
    mockEmbeddedState.source.sessions = [
      { id: 't1', title: '会话一' },
      { id: 't2', title: '会话二' },
    ];
    mockEmbeddedState.source.activeSessionId = 't1';

    render(<WallpaperPanel visible />);

    fireEvent.click(screen.getByText('新建会话'));
    expect(mockEmbeddedState.source.createSession).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.change(screen.getByTestId('session-select'), { target: { value: 't2' } });
    });
    expect(mockEmbeddedState.source.selectSession).toHaveBeenCalledWith('t2');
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

    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    fireEvent.click(screen.getByLabelText('关闭 AI 助手'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
