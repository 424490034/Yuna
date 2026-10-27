/**
 * useAgentChatSource TDD 测试
 * 覆盖: 发送请求体与 topic 一致性、思考/工具/附件/用量投影、审批与错误映射、失败重试
 */
import { act, renderHook } from '@testing-library/react';
import { useChatWithHistory } from '../../../../../../components/ai/shared/hooks/useChatWithHistory';
import { useTopicMessages } from '../../../../../../components/ai/shared/hooks/useTopicMessages';
import type { YuanUIMessage } from '../../../../../../components/ai/shared/types/message';
import {
  createChatState,
  createTopicResult,
} from '../../components/__tests__/helpers/agentChatFixtures';

// info mock 独立 Chat 实例与历史消息加载（由各用例注入数据）
jest.mock(
  '../../../../../../components/ai/shared/hooks/useChatWithHistory',
  () => ({ useChatWithHistory: jest.fn() }),
);
jest.mock(
  '../../../../../../components/ai/shared/hooks/useTopicMessages',
  () => ({ useTopicMessages: jest.fn() }),
);

// info 导入被测 hook 与 mock 函数引用
import { useAgentChatSource } from '../useAgentChatSource';

const mockedChatHistory = jest.mocked(useChatWithHistory);
const mockedTopicMessages = jest.mocked(useTopicMessages);

// info hook 入参
const PARAMS = { sessionId: 'session-1', agentId: 'agent-1', agentType: 'claudeCode' };

// info 构造带思考/工具/用量的历史 assistant 消息
function createRichAssistantMessage(): YuanUIMessage {
  return {
    id: 'h1',
    role: 'assistant',
    content: '回答',
    createdAt: 0,
    updatedAt: 0,
    parts: [
      { type: 'reasoning', text: '推理内容' },
      {
        type: 'data-tool-call',
        data: {
          toolCallId: 'tc1',
          toolName: 'Bash',
          args: { command: 'ls' },
          timestamp: 1,
        },
      },
    ] as unknown as YuanUIMessage['parts'],
    metadata: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
  };
}

// info 构造带附件的历史用户消息
function createFileUserMessage(): YuanUIMessage {
  return {
    id: 'h0',
    role: 'user',
    content: '看下文件',
    createdAt: 0,
    updatedAt: 0,
    parts: [
      {
        type: 'file',
        mediaType: 'text/plain',
        filename: 'a.txt',
        url: 'file:///tmp/a.txt',
      },
    ] as unknown as YuanUIMessage['parts'],
  };
}

describe('useAgentChatSource', () => {
  beforeEach(() => {
    mockedChatHistory.mockReset();
    mockedChatHistory.mockReturnValue(createChatState());
    mockedTopicMessages.mockReset();
    mockedTopicMessages.mockReturnValue(createTopicResult());
  });

  // info 发送请求体与历史 topic 使用同一会话 ID
  it('发送时 extraBody.agentSessionParams.sessionId 与 topic 一致', () => {
    const sendMessage = jest.fn();
    mockedChatHistory.mockReturnValue(createChatState({ sendMessage }));

    const { result } = renderHook(() => useAgentChatSource(PARAMS));

    expect(mockedTopicMessages).toHaveBeenCalledWith(
      'agent-session:session-1',
      expect.stringContaining('/api'),
      false,
    );
    expect(result.current.source.activeSessionId).toBe('session-1');

    act(() => {
      result.current.source.sendMessage('你好');
    });

    expect(sendMessage).toHaveBeenCalledWith('你好', {
      extraBody: {
        agentSessionParams: {
          agentId: 'agent-1',
          agentType: 'claudeCode',
          sessionId: 'session-1',
        },
      },
    });
  });

  // info 选择模型后发送请求体携带 modelId
  it('发送时把所选模型 id 透传到真实请求体', () => {
    const sendMessage = jest.fn();
    mockedChatHistory.mockReturnValue(createChatState({ sendMessage }));

    const { result } = renderHook(() => useAgentChatSource(PARAMS));

    act(() => {
      result.current.source.sendMessage('用这个模型回答', 'model-z');
    });

    expect(sendMessage).toHaveBeenCalledWith('用这个模型回答', {
      modelId: 'model-z',
      extraBody: {
        agentSessionParams: {
          agentId: 'agent-1',
          agentType: 'claudeCode',
          sessionId: 'session-1',
        },
      },
    });
  });

  // info 历史消息投影保留思考/工具/附件/用量
  it('历史投影包含 thinking/toolParts/files/tokenUsage', () => {
    mockedTopicMessages.mockReturnValue(
      createTopicResult({
        uiMessages: [createFileUserMessage(), createRichAssistantMessage()],
      }),
    );

    const { result } = renderHook(() => useAgentChatSource(PARAMS));
    const [userMessage, assistantMessage] = result.current.source.messages;

    expect(userMessage?.files?.[0]).toEqual({
      name: 'a.txt',
      path: 'file:///tmp/a.txt',
    });
    expect(assistantMessage?.thinking).toBe('推理内容');
    expect(assistantMessage?.toolParts?.[0]?.type).toBe('data-tool-call');
    expect(assistantMessage?.tokenUsage).toEqual({
      inputTokens: 10,
      outputTokens: 5,
      totalTokens: 15,
    });
  });

  // info 实时消息思考/工具与审批、错误、重生成透传
  it('实时消息保留思考工具，并透传审批与错误', () => {
    const approveApproval = jest.fn();
    const denyApproval = jest.fn();
    const regenerateFrom = jest.fn();
    mockedChatHistory.mockReturnValue(
      createChatState({
        messages: [
          {
            id: 'live-1',
            role: 'assistant',
            content: '流式回答',
            thinking: '实时推理',
            toolParts: [
              {
                type: 'data-tool-result',
                data: {
                  toolCallId: 'tc1',
                  toolName: 'Bash',
                  result: 'ok',
                  isError: false,
                  timestamp: 2,
                },
              },
            ],
            timestamp: 0,
          },
        ],
        pendingApprovals: [
          {
            approvalId: 'ap1',
            toolCallId: 'tc1',
            toolName: 'Bash',
            toolArgs: { command: 'ls' },
          },
        ],
        approveApproval,
        denyApproval,
        regenerateFrom,
        error: new Error('boom'),
      }),
    );

    const { result } = renderHook(() => useAgentChatSource(PARAMS));
    const { source } = result.current;

    expect(source.messages[0]?.thinking).toBe('实时推理');
    expect(source.messages[0]?.toolParts?.[0]?.type).toBe('data-tool-result');
    expect(source.pendingApprovals).toHaveLength(1);
    expect(source.pendingApprovals?.[0]?.toolName).toBe('Bash');
    expect(source.errorMessage).toBe('boom');

    act(() => {
      source.approveApproval?.('ap1');
      source.denyApproval?.('ap1');
    });
    expect(approveApproval).toHaveBeenCalledWith('ap1');
    expect(denyApproval).toHaveBeenCalledWith('ap1');
  });

  // info 内存锚点重试携带模型 id
  it('重试内存用户消息时透传 modelId 且不再走无模型重生成', () => {
    const sendMessage = jest.fn();
    const setMessages = jest.fn();
    const regenerateFrom = jest.fn();
    mockedChatHistory.mockReturnValue(
      createChatState({
        messages: [
          { id: 'u1', role: 'user', content: '重试内存', timestamp: 0 },
          { id: 'a1', role: 'assistant', content: '', timestamp: 0 },
        ],
        sendMessage,
        setMessages,
        regenerateFrom,
      }),
    );

    const { result } = renderHook(() => useAgentChatSource(PARAMS));

    act(() => {
      result.current.source.regenerateFrom?.('u1', 'model-a');
    });

    expect(setMessages).toHaveBeenCalled();
    expect(regenerateFrom).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledWith('重试内存', {
      modelId: 'model-a',
      extraBody: {
        agentSessionParams: {
          agentId: 'agent-1',
          agentType: 'claudeCode',
          sessionId: 'session-1',
        },
        parentAnchorId: 'u1',
        trigger: 'regenerate-message',
      },
    });
  });

  // info 历史锚点重试携带模型 id
  it('重试历史用户消息时透传 modelId 与 parentAnchorId', () => {
    const sendMessage = jest.fn();
    mockedChatHistory.mockReturnValue(createChatState({ sendMessage }));
    mockedTopicMessages.mockReturnValue(
      createTopicResult({
        uiMessages: [
          {
            id: 'h9',
            role: 'user',
            content: '重试我',
            createdAt: 0,
            updatedAt: 0,
            parts: [] as YuanUIMessage['parts'],
          },
        ],
      }),
    );

    const { result } = renderHook(() => useAgentChatSource(PARAMS));

    act(() => {
      result.current.source.regenerateFrom?.('h9', 'model-h');
    });

    expect(sendMessage).toHaveBeenCalledWith('重试我', {
      modelId: 'model-h',
      extraBody: {
        agentSessionParams: {
          agentId: 'agent-1',
          agentType: 'claudeCode',
          sessionId: 'session-1',
        },
        parentAnchorId: 'h9',
        trigger: 'regenerate-message',
      },
    });
  });

  // info 历史锚点重试：回退为带 parentAnchorId 的分支重生成
  it('重试历史用户消息时透传 parentAnchorId 与重生成标记', () => {
    const sendMessage = jest.fn();
    mockedChatHistory.mockReturnValue(createChatState({ sendMessage }));
    mockedTopicMessages.mockReturnValue(
      createTopicResult({
        uiMessages: [
          {
            id: 'h9',
            role: 'user',
            content: '重试我',
            createdAt: 0,
            updatedAt: 0,
            parts: [] as YuanUIMessage['parts'],
          },
        ],
      }),
    );

    const { result } = renderHook(() => useAgentChatSource(PARAMS));

    act(() => {
      result.current.retryLastTurn();
    });

    expect(sendMessage).toHaveBeenCalledWith('重试我', {
      extraBody: {
        agentSessionParams: {
          agentId: 'agent-1',
          agentType: 'claudeCode',
          sessionId: 'session-1',
        },
        parentAnchorId: 'h9',
        trigger: 'regenerate-message',
      },
    });
  });
});
