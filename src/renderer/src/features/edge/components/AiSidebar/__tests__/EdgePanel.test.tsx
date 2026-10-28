// info EdgePanel 集成测试：面板容器、原生消息/审批、快捷指令与 I18n 接线
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  UserThemeProvider,
  useUserThemeContext,
} from '../../../../../providers/userThemeConfig';
import type {
  YunaPanelChatSource,
  YunaPanelNativeRuntime,
  YunaPanelProps,
} from '../../../../ai/yunaPanel/types';
import type { EdgeScreenshotApi, EdgeTabInfo } from '../types';
import {
  resetYunaModelBridgeForTests,
  setYunaModelBridgeSelectionForTests,
} from '../../../../ai/yunaPanel/__tests__/helpers/modelBridgeTestUtils';
import { VoidSendHarness } from './helpers/edgePanelHarness';
import { createNative, createSource, createTabInfo } from './helpers/edgePanelFixtures';
import {
  readEdgeYunaProbe,
  resetEdgeYunaProbeForTests,
} from '../utils/edgeYunaProbe';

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

// info 嵌入会话桩：容器内部创建，测试通过该桩注入数据源与翻译
const mockEmbedded: {
  source: YunaPanelChatSource;
  native: YunaPanelNativeRuntime;
  sendWithCapabilities: jest.Mock<Promise<void>, [string, string?, Record<string, unknown>?]>;
  autoApproveActive: boolean;
  unsupportedCapabilities: readonly string[];
  screenshot: EdgeScreenshotApi;
} = {
  source: {} as YunaPanelChatSource,
  native: {} as YunaPanelNativeRuntime,
  sendWithCapabilities: jest.fn<Promise<void>, [string, string?, Record<string, unknown>?]>(
    async () => undefined,
  ),
  autoApproveActive: false,
  unsupportedCapabilities: [],
  screenshot: {
    screenshotId: null,
    capturing: false,
    error: null,
    capture: jest.fn(async () => undefined),
    clear: jest.fn(),
  },
};

// info hook 入参捕获
const mockHookState: {
  tabInfo: EdgeTabInfo | null;
  t: YunaPanelProps['t'] | null;
} = { tabInfo: null, t: null };

// info 统一流发送槽捕获（验证 capabilities 透传）
const mockSenderState: {
  sender:
    | ((text: string, modelId?: string, capabilities?: Record<string, unknown>) => void)
    | null;
} = { sender: null };

jest.mock('../../../../../components/ai/shared/transport/unifiedStreamSender', () => ({
  registerUnifiedStreamSender: (
    sender: (text: string, modelId?: string, capabilities?: Record<string, unknown>) => void,
  ) => {
    mockSenderState.sender = sender;
  },
  unregisterUnifiedStreamSender: () => {
    mockSenderState.sender = null;
  },
}));

jest.mock('../hooks/useEdgeYunaChat', () => ({
  useEdgeYunaChat: (params: { tabInfo: EdgeTabInfo | null; t: YunaPanelProps['t'] }) => {
    mockHookState.tabInfo = params.tabInfo;
    mockHookState.t = params.t;
    return mockEmbedded;
  },
}));

import { EdgePanel } from '../adapters/EdgePanel';

// info 主题切换宿主：验证侧栏壳底色跟随主应用主题
const EdgeThemeHarness: React.FC = () => {
  // info 主应用主题切换入口
  const { updateTheme } = useUserThemeContext();
  return (
    <>
      <button type="button" onClick={updateTheme}>
        toggle-theme
      </button>
      <EdgePanel tabInfo={createTabInfo()} />
    </>
  );
};

// info 渲染面板容器（数据源由 hook 桩提供）
function renderPanel(
  tabInfo: EdgeTabInfo | null = createTabInfo(),
  title?: string,
  legacySessionId?: string,
) {
  return render(
    <EdgePanel
      tabInfo={tabInfo}
      legacySessionId={legacySessionId}
      title={title}
      onClose={jest.fn()}
    />,
  );
}

describe('EdgePanel', () => {
  beforeEach(() => {
    resetYunaModelBridgeForTests();
    resetEdgeYunaProbeForTests();
    mockHookState.tabInfo = null;
    mockHookState.t = null;
    mockEmbedded.source = createSource();
    mockEmbedded.native = createNative();
    mockEmbedded.sendWithCapabilities = jest.fn<
      Promise<void>,
      [string, string?, Record<string, unknown>?]
    >(async () => undefined);
    mockEmbedded.autoApproveActive = false;
    mockEmbedded.unsupportedCapabilities = [];
    mockEmbedded.screenshot = {
      screenshotId: null,
      capturing: false,
      error: null,
      capture: jest.fn(async () => undefined),
      clear: jest.fn(),
    };
    mockSenderState.sender = null;
  });

  it('渲染 yuna 作用域、面板与 Edge 默认快捷分组', () => {
    const { container } = renderPanel();

    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    expect(screen.getByText('快捷操作')).toBeInTheDocument();
    expect(screen.getByText('功能指南')).toBeInTheDocument();
    expect(mockHookState.tabInfo).toMatchObject({ url: 'https://example.com/docs/page?q=1' });
  });

  it('点击快捷指令回填并发送对应 prompt', () => {
    const sendMessage = jest.fn();
    mockEmbedded.source = createSource({ sendMessage });
    renderPanel();

    fireEvent.click(screen.getByText('总结页面'));

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith('请总结当前页面的核心内容');
  });

  it('快捷指令按当前选中模型透传 modelId', () => {
    setYunaModelBridgeSelectionForTests('model-q');
    const sendMessage = jest.fn();
    mockEmbedded.source = createSource({ sendMessage });
    renderPanel();

    fireEvent.click(screen.getByText('总结页面'));

    expect(sendMessage).toHaveBeenCalledWith('请总结当前页面的核心内容', 'model-q');
  });

  it('快捷指令发送期间锁定输入区，结束后恢复', async () => {
    let resolveSend: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSend = resolve;
    });
    const sendMessage = jest.fn(() => pending);
    mockEmbedded.source = createSource({ sendMessage });
    renderPanel();

    // info 先写入输入内容，确认未锁定时可发送
    fireEvent.click(screen.getByText('fill-composer'));
    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-can-send', 'true');

    // info 快捷指令发送期间输入区锁定，点击发送不会产生第二次请求
    fireEvent.click(screen.getByText('总结页面'));
    expect(panel).toHaveAttribute('data-can-send', 'false');
    fireEvent.click(screen.getByText('send-composer'));
    expect(sendMessage).toHaveBeenCalledTimes(1);

    resolveSend();
    await waitFor(() => expect(panel).toHaveAttribute('data-can-send', 'true'));
  });

  it('头部展示当前标签页的 URL 主机名与标题', () => {
    renderPanel();

    expect(screen.getByText('example.com')).toBeInTheDocument();
    expect(screen.getByText('示例页面')).toBeInTheDocument();
  });

  it('无标签页上下文时使用标题兜底', () => {
    renderPanel(null, 'Edge AI 助手');

    expect(screen.getByText('Edge AI 助手')).toBeInTheDocument();
  });

  it('保留截图入口，不再渲染元素选择与高亮', () => {
    const { container } = renderPanel();

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-has-prefix', 'false');
    expect(screen.queryByTitle('选择页面元素')).toBeNull();
    expect(screen.queryByLabelText('清除已选元素')).toBeNull();
    // info 旧元素选择图标路径不应出现；截图入口由面板头部提供
    expect(container.querySelector('.anticon-select')).toBeNull();
    expect(screen.getByLabelText('截图当前页面')).toBeInTheDocument();
  });

  it('已附加截图时展示指示，截图中禁用按钮', () => {
    mockEmbedded.screenshot = {
      screenshotId: '.yuna/ide-attachments/1-abc-shot.png',
      capturing: true,
      error: '截图失败：超时',
      capture: jest.fn(async () => undefined),
      clear: jest.fn(),
    };
    renderPanel();

    expect(screen.getByText('已附加截图')).toBeInTheDocument();
    const button = screen.getByLabelText('截图当前页面');
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('截图失败：超时');
  });

  it('生成中按原生等待态渲染并隐藏快捷指令', () => {
    mockEmbedded.source = createSource({ messages: [], isStreaming: true });
    mockEmbedded.native = createNative({
      persistedMessages: [{ role: 'user', content: '你好' }],
      awaitingReply: true,
    });
    renderPanel();

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-awaiting', 'true');
    expect(panel).toHaveAttribute('data-bubbles', '2');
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
    mockEmbedded.source = createSource({ createSession });
    renderPanel();

    fireEvent.click(screen.getByText('新建会话'));
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText('创建中…')).toBeDisabled();

    await act(async () => {
      resolveCreate();
      await pending;
    });
    await waitFor(() => expect(screen.getByText('新建会话')).toBeInTheDocument());
  });

  it('原生会话无消息时展示快捷指令并走同一发送入口', () => {
    const sendMessage = jest.fn();
    mockEmbedded.source = createSource({ sendMessage });
    renderPanel();

    fireEvent.click(screen.getByText('总结页面'));

    expect(sendMessage).toHaveBeenCalledWith('请总结当前页面的核心内容');
  });

  it('原生会话消息驱动面板并隐藏欢迎态快捷指令', () => {
    mockEmbedded.source = createSource({ messages: [] });
    mockEmbedded.native = createNative({
      persistedMessages: [
        { role: 'user', content: '页面总结' },
        { role: 'assistant', content: '总结结果' },
      ],
    });
    renderPanel();

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '2');
    expect(panel).toHaveAttribute('data-has-conversation', 'true');
    expect(screen.queryByText('快捷操作')).toBeNull();
  });

  it('失败轮次渲染错误消息并触发真实重试回调', () => {
    // info 失败轮次：用户提问 + 失败 assistant
    const onRetryFailedAssistant = jest.fn();
    mockEmbedded.native = createNative({
      persistedMessages: [
        { role: 'user', content: '总结页面' },
        {
          role: 'assistant',
          content: '网络失败，请稍后重试',
          status: 'failed',
          error: { detail: '网络失败', retryable: true },
        },
      ],
      onRetryFailedAssistant,
    });

    renderPanel();

    // info 失败消息进入面板且带重试入口
    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '2');
    expect(panel).toHaveAttribute('data-failed', '1');

    fireEvent.click(screen.getByText('retry'));
    expect(onRetryFailedAssistant).toHaveBeenCalledWith(1);
  });

  it('尾部空白 assistant 不渲染空白气泡', () => {
    // info 尾部空白 assistant（无正文/思考/终态）
    mockEmbedded.native = createNative({
      persistedMessages: [
        { role: 'user', content: '页面总结' },
        { role: 'assistant', content: '   ' },
      ],
    });

    renderPanel();

    // info 空白 assistant 被投影过滤，仅保留用户消息
    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-failed', '0');
  });

  it('侧栏壳底色跟随主应用主题切换', () => {
    // info 渲染可切换主题的侧栏宿主
    const { container } = render(
      <UserThemeProvider>
        <EdgeThemeHarness />
      </UserThemeProvider>,
    );
    // info 侧栏壳根容器
    const frame = container.querySelector('[data-shell-theme]');
    expect(frame).toHaveAttribute('data-shell-theme', 'white');

    fireEvent.click(screen.getByText('toggle-theme'));

    // info 主题切换后壳底色同步为深色方案
    expect(container.querySelector('[data-shell-theme]')).toHaveAttribute(
      'data-shell-theme',
      'dark',
    );
  });

  it('原生审批卡回写到 yuna 审批通道', () => {
    const respondToolApproval = jest.fn();
    mockEmbedded.native = createNative({
      toolApprovalRequest: { approvalId: 'a1', toolName: 'Bash' },
      respondToolApproval,
    });
    renderPanel();

    expect(screen.getByTestId('agent-chat-panel')).toHaveAttribute('data-approval', 'a1');
    fireEvent.click(screen.getByText('批准工具'));
    expect(respondToolApproval).toHaveBeenCalledWith(true);
  });

  it('诊断探针同时保留旧会话 id 与 yuna 线程 id', () => {
    renderPanel(createTabInfo(), undefined, 'legacy-1');

    expect(readEdgeYunaProbe()).toMatchObject({
      legacySessionId: 'legacy-1',
      yunaThreadId: 't1',
    });
  });

  it('统一流发送槽透传 capabilities 到嵌入会话', () => {
    renderPanel();

    expect(mockSenderState.sender).not.toBeNull();
    mockSenderState.sender?.('引导消息', 'model-x', { permissionMode: 'auto' });

    expect(mockEmbedded.sendWithCapabilities).toHaveBeenCalledWith(
      '引导消息',
      'model-x',
      { permissionMode: 'auto' },
    );
  });

  it('嵌入会话使用 yuna I18n 翻译函数而非原始 key', () => {
    renderPanel();

    expect(mockHookState.t).not.toBeNull();
    expect(mockHookState.t?.('app.noModelSelected')).toBe('请选择模型后重试');
    expect(mockHookState.t?.('app.noModelSelected')).not.toBe('app.noModelSelected');
  });
});
