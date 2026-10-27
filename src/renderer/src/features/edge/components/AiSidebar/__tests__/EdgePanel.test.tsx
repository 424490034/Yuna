import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { YunaPanelChatSource } from '../../../../ai/yunaPanel/types';
import type { EdgeTabInfo } from '../types';
import { EdgePanel } from '../adapters/EdgePanel';
import {
  resetYunaModelBridgeForTests,
  setYunaModelBridgeSelectionForTests,
} from '../../../../ai/yunaPanel/__tests__/helpers/modelBridgeTestUtils';
import { VoidSendHarness } from './helpers/edgePanelHarness';

// info panelEntry 完整闭包依赖 import.meta.env 与 worker，测试以最小契约替代
jest.mock('../../../../../../packages/ide/src/features/yuna/panelEntry', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { createYunaPanelEntryMock } = jest.requireActual<
    typeof import('./helpers/yunaPanelEntryMock')
  >('./helpers/yunaPanelEntryMock');
  return createYunaPanelEntryMock(ReactActual);
});

// info antd Select 桩：避免弹层/虚拟列表在 jsdom 留下未释放句柄
jest.mock('antd', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { createAntdSelectMock } = jest.requireActual<
    typeof import('./helpers/antdSelectMock')
  >('./helpers/antdSelectMock');
  return createAntdSelectMock(ReactActual);
});

// info 构造真实形态的 Edge 对话源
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

// info 构造标签页上下文
function createTabInfo(overrides: Partial<EdgeTabInfo> = {}): EdgeTabInfo {
  return {
    id: 'tab-1',
    title: '示例页面',
    url: 'https://example.com/docs/page?q=1',
    ...overrides,
  };
}

describe('EdgePanel', () => {
  beforeEach(() => {
    resetYunaModelBridgeForTests();
  });

  it('渲染 yuna 作用域、面板与 Edge 默认快捷分组', () => {
    const { container } = render(
      <EdgePanel chat={createSource()} tabInfo={createTabInfo()} onClose={jest.fn()} />,
    );

    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    expect(screen.getByText('快捷操作')).toBeInTheDocument();
    expect(screen.getByText('功能指南')).toBeInTheDocument();
  });

  it('点击快捷指令回填并发送对应 prompt', () => {
    const sendMessage = jest.fn();
    render(<EdgePanel chat={createSource({ sendMessage })} tabInfo={createTabInfo()} />);

    fireEvent.click(screen.getByText('总结页面'));

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith('请总结当前页面的核心内容');
  });

  it('快捷指令按当前选中模型透传 modelId', () => {
    setYunaModelBridgeSelectionForTests('model-q');
    const sendMessage = jest.fn();
    render(<EdgePanel chat={createSource({ sendMessage })} tabInfo={createTabInfo()} />);

    fireEvent.click(screen.getByText('总结页面'));

    expect(sendMessage).toHaveBeenCalledWith('请总结当前页面的核心内容', 'model-q');
  });

  it('头部展示当前标签页的 URL 主机名与标题', () => {
    render(<EdgePanel chat={createSource()} tabInfo={createTabInfo()} />);

    expect(screen.getByText('example.com')).toBeInTheDocument();
    expect(screen.getByText('示例页面')).toBeInTheDocument();
  });

  it('无标签页上下文时使用标题兜底', () => {
    render(<EdgePanel chat={createSource()} tabInfo={null} title="Edge AI 助手" />);

    expect(screen.getByText('Edge AI 助手')).toBeInTheDocument();
  });

  it('不再渲染元素选择、高亮与截图入口', () => {
    const { container } = render(
      <EdgePanel chat={createSource()} tabInfo={createTabInfo()} />,
    );

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-has-prefix', 'false');
    expect(screen.queryByTitle('选择页面元素')).toBeNull();
    expect(screen.queryByTitle('截图当前页面')).toBeNull();
    expect(screen.queryByLabelText('清除已选元素')).toBeNull();
    // info 旧 EdgeSenderFooter 的图标路径不应出现（选择元素 / 截图）
    expect(container.querySelector('.anticon-select')).toBeNull();
    expect(container.querySelector('.anticon-camera')).toBeNull();
  });

  it('生成中不追加空 assistant 气泡，并隐藏快捷指令', () => {
    render(
      <EdgePanel
        chat={createSource({
          messages: [{ id: 'm1', role: 'user', content: '你好' }],
          isStreaming: true,
        })}
        tabInfo={createTabInfo()}
      />,
    );

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-awaiting', 'false');
    expect(panel).toHaveAttribute('data-bubbles', '1');
    expect(screen.queryByText('快捷操作')).toBeNull();
  });

  it('真实 void 发送契约下连点只发送一次，流结束后恢复', async () => {
    const onSend = jest.fn();

    render(<VoidSendHarness onSend={onSend} />);

    // info 同一事件循环内连续点击：同步门闩保证只发一次
    const actionButton = screen.getByText('总结页面');
    act(() => {
      actionButton.click();
      actionButton.click();
    });

    expect(onSend).toHaveBeenCalledTimes(1);
    // info 宿主流式开始后面板隐藏欢迎态快捷指令
    expect(screen.queryByTestId('quick-actions-guard')).toBeNull();

    // info 结束流式后欢迎态恢复且门闩已释放
    fireEvent.click(screen.getByText('结束流式'));
    await waitFor(() =>
      expect(screen.getByTestId('quick-actions-guard')).toHaveAttribute('aria-busy', 'false'),
    );

    // info 门闩释放后允许再次发送
    fireEvent.click(screen.getByText('总结页面'));
    expect(onSend).toHaveBeenCalledTimes(2);
  });

  it('新建会话后端调用期间展示 loading 并禁用', async () => {
    let resolveCreate: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveCreate = resolve;
    });
    const createSession = jest.fn(() => pending);

    render(<EdgePanel chat={createSource({ createSession })} tabInfo={createTabInfo()} />);

    fireEvent.click(screen.getByText('新建会话'));
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText('创建中…')).toBeDisabled();

    await act(async () => {
      resolveCreate();
      await pending;
    });
    await waitFor(() => expect(screen.getByText('新建会话')).toBeInTheDocument());
  });
});
