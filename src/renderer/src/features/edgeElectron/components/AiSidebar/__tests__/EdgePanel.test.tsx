// info EdgePanel 集成测试：面板容器、原生消息/审批、快捷指令、对话 Tab 栏与 I18n 接线
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  UserThemeProvider,
  useUserThemeContext,
} from '../../../../../providers/userThemeConfig';
import type { YunaPanelProps } from '../../../../ai/yunaPanel/types';
import type { YunaEmbeddedChatResult } from '../../../../../../packages/agent-chat/src/runtime/useYunaEmbeddedChat';
import type { EdgeTabInfo } from '../types';
import {
  resetYunaModelBridgeForTests,
} from '../../../../ai/yunaPanel/__tests__/helpers/modelBridgeTestUtils';
import {
  createEmbeddedChat,
  createNative,
  createSource,
  createTabInfo,
} from './helpers/edgePanelFixtures';
import {
  readEdgeYunaProbe,
  resetEdgeYunaProbeForTests,
} from '../utils/edgeYunaProbe';

// info panelEntry 完整闭包依赖 import.meta.env 与 worker，测试以最小契约替代
jest.mock('../../../../../../packages/agent-chat/src/panelEntry', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { createYunaPanelEntryMock } = jest.requireActual<
    typeof import('./helpers/yunaPanelEntryMock')
  >('./helpers/yunaPanelEntryMock');
  return createYunaPanelEntryMock(ReactActual);
});

// info 嵌入会话桩：容器内部创建，测试通过该桩注入数据源与翻译
let mockEmbedded: YunaEmbeddedChatResult;

// info hook 入参捕获
const mockHookState: {
  t: YunaPanelProps['t'] | null;
  createEnvelopeShell: ((shell: {
    invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  }) => { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> }) | null;
} = { t: null, createEnvelopeShell: null };

// info 统一流发送槽捕获（验证 capabilities 透传）
const mockSenderState: {
  sender:
    | ((text: string, modelId?: string, capabilities?: Record<string, unknown>) => void)
    | null;
} = { sender: null };

jest.mock('../../../../../components/ai/base/transport/unifiedStreamSender', () => ({
  registerUnifiedStreamSender: (
    sender: (text: string, modelId?: string, capabilities?: Record<string, unknown>) => void,
  ) => {
    mockSenderState.sender = sender;
  },
  unregisterUnifiedStreamSender: () => {
    mockSenderState.sender = null;
  },
}));

jest.mock('../../../../../../packages/agent-chat/src/runtime/useYunaEmbeddedChat', () => ({
  useYunaEmbeddedChat: (params: {
    t: YunaPanelProps['t'];
    createEnvelopeShell?: (shell: {
      invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
    }) => { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };
  }) => {
    mockHookState.t = params.t;
    mockHookState.createEnvelopeShell = params.createEnvelopeShell ?? null;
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
function renderPanel(tabInfo: EdgeTabInfo | null = createTabInfo(), onClose = jest.fn()) {
  return render(<EdgePanel tabInfo={tabInfo} onClose={onClose} />);
}

describe('EdgePanel', () => {
  beforeEach(() => {
    resetYunaModelBridgeForTests();
    resetEdgeYunaProbeForTests();
    mockHookState.createEnvelopeShell = null;
    mockHookState.t = null;
    mockEmbedded = createEmbeddedChat();
    mockSenderState.sender = null;
  });

  it('渲染 yuna 作用域、面板、对话 Tab 栏与空态单 logo', async () => {
    const { container } = renderPanel();

    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    expect(screen.getByTestId('editor-chat-rail')).toHaveAttribute('data-threads', '1');
    expect(screen.getByTestId('editor-chat-rail')).toHaveAttribute('data-current', 't1');
    expect(screen.getByTestId('embedded-empty-logo')).toBeInTheDocument();
    // info 浏览器域信封：createEnvelopeShell 为 chat:send 注入当前标签页上下文
    const baseInvoke = jest.fn(async () => ({}));
    const envelopeShell = mockHookState.createEnvelopeShell?.({ invoke: baseInvoke });
    await envelopeShell?.invoke('chat:send', { threadId: 't1', text: 'hi' });
    expect(baseInvoke).toHaveBeenCalledWith(
      'chat:send',
      expect.objectContaining({
        featureType: 'browser',
        featureContext: expect.objectContaining({
          browserTab: expect.objectContaining({ url: 'https://example.com/docs/page?q=1' }),
        }),
      }),
    );
  });

  it('对话 Tab 栏关闭按钮触发面板关闭回调', () => {
    const onClose = jest.fn();
    renderPanel(createTabInfo(), onClose);

    fireEvent.click(screen.getByLabelText('关闭'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('空态仅渲染单 logo，不渲染快捷指令与背景面板', () => {
    renderPanel();

    expect(screen.getByTestId('embedded-empty-logo')).toBeInTheDocument();
    expect(screen.queryByTestId('quick-actions-guard')).toBeNull();
    expect(screen.queryByText('快捷操作')).toBeNull();
  });

  it('生成中按原生等待态渲染并隐藏空态 logo', () => {
    mockEmbedded = createEmbeddedChat({
      source: createSource({ messages: [], isStreaming: true }),
      native: createNative({
        persistedMessages: [{ role: 'user', content: '你好' }],
        awaitingReply: true,
      }),
    });
    renderPanel();

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-awaiting', 'true');
    expect(panel).toHaveAttribute('data-bubbles', '2');
    expect(screen.queryByTestId('embedded-empty-logo')).toBeNull();
  });

  it('原生会话消息驱动面板并隐藏空态 logo', () => {
    mockEmbedded = createEmbeddedChat({
      source: createSource({ messages: [] }),
      native: createNative({
        persistedMessages: [
          { role: 'user', content: '页面总结' },
          { role: 'assistant', content: '总结结果' },
        ],
      }),
    });
    renderPanel();

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '2');
    expect(panel).toHaveAttribute('data-has-conversation', 'true');
    expect(screen.queryByTestId('embedded-empty-logo')).toBeNull();
  });

  it('失败轮次渲染错误消息并触发真实重试回调', () => {
    // info 失败轮次：用户提问 + 失败 assistant
    const onRetryFailedAssistant = jest.fn();
    mockEmbedded = createEmbeddedChat({
      native: createNative({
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
      }),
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
    mockEmbedded = createEmbeddedChat({
      native: createNative({
        persistedMessages: [
          { role: 'user', content: '页面总结' },
          { role: 'assistant', content: '   ' },
        ],
      }),
    });

    renderPanel();

    // info 空白 assistant 被投影过滤，仅保留用户消息
    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-failed', '0');
  });

  it('侧栏壳跟随应用主题切换', () => {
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

    // info 主应用切到深色后抽屉同步为深色
    expect(container.querySelector('[data-shell-theme]')).toHaveAttribute(
      'data-shell-theme',
      'dark',
    );
  });

  it('原生审批卡回写到 yuna 审批通道', () => {
    const respondToolApproval = jest.fn();
    mockEmbedded = createEmbeddedChat({
      native: createNative({
        toolApprovalRequest: { approvalId: 'a1', toolName: 'Bash' },
        respondToolApproval,
      }),
    });
    renderPanel();

    expect(screen.getByTestId('agent-chat-panel')).toHaveAttribute('data-approval', 'a1');
    fireEvent.click(screen.getByText('批准工具'));
    expect(respondToolApproval).toHaveBeenCalledWith(true);
  });

  it('诊断探针的会话标识与 yuna 线程 id 同源', () => {
    renderPanel();

    expect(readEdgeYunaProbe()).toMatchObject({
      sessionId: 't1',
      yunaThreadId: 't1',
    });
  });

  it('统一流发送槽透传 capabilities 到嵌入会话', () => {
    renderPanel();

    expect(mockSenderState.sender).not.toBeNull();
    mockSenderState.sender?.('引导消息', 'model-x', { permissionMode: 'auto' });

    expect(mockEmbedded.source.sendMessage).toHaveBeenCalledWith(
      '引导消息',
      'model-x',
      undefined,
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
