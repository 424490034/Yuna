// info edgeChatPanelMocks — EdgeChatPanel 集成测试用的面板桩与会话桩
import type { YunaPanelChatSource } from '../../../../../ai/yunaPanel/types';
import type { EdgeTabInfo } from '../../types';
import type { EdgeConversationSessions } from '../../hooks/useEdgeConversationSessions';

// info 生成 EdgePanel 桩：把对话源能力暴露为可点击按钮与 data 属性
export function createEdgePanelMock(
  ReactActual: typeof import('react'),
): Record<string, unknown> {
  // info 面板桩组件
  const MockEdgePanel = (props: {
    chat: YunaPanelChatSource;
    tabInfo: EdgeTabInfo | null;
    title?: string;
  }) => {
    // info 发送返回类型（promise/void）观察值
    const [sendResult, setSendResult] = ReactActual.useState('none');
    // info 消息投影文本（验证去重与覆盖）
    const contents = props.chat.messages
      .map((message) => `${message.id ?? ''}:${message.content}`)
      .join('|');
    // info 动作按钮生成器
    const action = (label: string, onClick: () => void) =>
      ReactActual.createElement('button', { type: 'button', onClick }, label);

    return ReactActual.createElement(
      'div',
      {
        'data-testid': 'edge-panel',
        'data-tab-url': props.tabInfo?.url ?? '',
        'data-tab-title': props.tabInfo?.title ?? '',
        'data-messages': String(props.chat.messages.length),
        'data-contents': contents,
        'data-approvals': String(props.chat.pendingApprovals?.length ?? 0),
        'data-sessions': String(props.chat.sessions?.length ?? 0),
        'data-send-result': sendResult,
      },
      action('发送', () => {
        const result = props.chat.sendMessage('你好');
        setSendResult(
          result && typeof (result as Promise<void>).then === 'function' ? 'promise' : 'void',
        );
      }),
      action('带模型发送', () => {
        const result = props.chat.sendMessage('模型消息', 'model-y');
        setSendResult(
          result && typeof (result as Promise<void>).then === 'function' ? 'promise' : 'void',
        );
      }),
      action('带模型重试', () => props.chat.regenerateFrom?.('u1', 'model-r')),
      action('停止', () => props.chat.stopGeneration()),
      action('新建', () => {
        void props.chat.createSession?.();
      }),
      action('切换', () => {
        void props.chat.selectSession?.('session-2');
      }),
    );
  };

  return { EdgePanel: MockEdgePanel };
}

// info 构造会话管理器桩
export function createTestSessions(
  overrides: Partial<EdgeConversationSessions> = {},
): EdgeConversationSessions {
  return {
    list: [{ id: 'session-1', title: '会话一', lastActiveAt: 0, messageCount: 0 }],
    loading: false,
    activeSessionId: 'session-1',
    activeTitle: '会话一',
    select: jest.fn(async () => undefined),
    createNew: jest.fn(async () => undefined),
    ensureActiveSession: jest.fn(async () => 'session-1'),
    remove: jest.fn(async () => undefined),
    rename: jest.fn(async () => undefined),
    clearAll: jest.fn(async () => undefined),
    ...overrides,
  };
}
