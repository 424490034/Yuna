/**
 * @jest-environment jsdom
 */
// info useChatWithHistory 测试 — regenerateFrom（D5）+ deleteMessage（review R2 能力补充）
// info 覆盖：锚点定位与本地修剪 / parentAnchorId + regenerate-message 触发体 / DB 删除 + 本地同步

// info mock axios（transport 底层 POST + deleteMessage 端点）
jest.mock('axios', () => ({
  __esModule: true,
  default: { post: jest.fn() },
}));

// info mock getServePort
jest.mock('../../../../../../setupAxios', () => ({
  getServePort: jest.fn(() => 13114),
}));

// info mock @ai-sdk/react useChat（受控 messages/status/sendMessage/setMessages）
const mockAiSetMessages = jest.fn();
const mockAiSendMessage = jest.fn();
const mockAiMessages = [
  {
    id: 'u1',
    role: 'user',
    parts: [{ type: 'text', text: '第一问' }],
  },
  {
    id: 'a1',
    role: 'assistant',
    parts: [{ type: 'text', text: '第一答' }],
  },
  {
    id: 'u2',
    role: 'user',
    parts: [{ type: 'text', text: '锚点问' }],
  },
  {
    id: 'a2',
    role: 'assistant',
    parts: [{ type: 'text', text: '锚点答' }],
  },
];

jest.mock('@ai-sdk/react', () => ({
  // info useChat 返回受控状态；Chat 仅作类型占位
  useChat: () => ({
    messages: mockAiMessages,
    status: 'ready',
    error: undefined,
    sendMessage: mockAiSendMessage,
    stop: jest.fn(),
    setMessages: mockAiSetMessages,
  }),
  Chat: class {},
}));

// info mock ipcRendererInvoke（审批/stop 链路不触发，仅隔离）
jest.mock('../../../../../utils/ipcRenderer/ipcBasics', () => ({
  ipcRendererInvoke: jest.fn(),
}));

import { renderHook, act } from '@testing-library/react';
import axios from 'axios';
import { useChatWithHistory } from '../useChatWithHistory';

// info mock ipcRenderer（IpcChatTransport 构造期订阅）
beforeAll(() => {
  (window as unknown as { electron: unknown }).electron = {
    ipcRenderer: { on: jest.fn(() => jest.fn()) },
  };
});

describe('useChatWithHistory regenerateFrom（统一流重生成 D5）', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // 测试用例: 锚点重生成 — 本地修剪到锚点 + sendMessage 携带 parentAnchorId/trigger
  it('修剪到锚点并以 regenerate-message 触发', () => {
    const { result } = renderHook(() => useChatWithHistory('chat-regen'));

    act(() => {
      (result.current as unknown as { regenerateFrom?: (id: string) => void })
        .regenerateFrom?.('u2');
    });

    // info 本地修剪：移除锚点之后的 assistant 行（u2 保留）
    expect(mockAiSetMessages).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'u1' }),
      expect.objectContaining({ id: 'a1' }),
      expect.objectContaining({ id: 'u2' }),
    ]);

    // info sendMessage 携带 parentAnchorId + regenerate-message（IpcChatTransport 据此构造请求体）
    expect(mockAiSendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ text: '锚点问' }),
      expect.objectContaining({
        body: expect.objectContaining({
          parentAnchorId: 'u2',
          trigger: 'regenerate-message',
        }),
      }),
    );
  });

  // 测试用例: 锚点不存在时静默忽略（不触发发送）
  it('锚点不存在时静默忽略', () => {
    const { result } = renderHook(() => useChatWithHistory('chat-regen'));

    act(() => {
      (result.current as unknown as { regenerateFrom?: (id: string) => void })
        .regenerateFrom?.('not-exist');
    });

    expect(mockAiSetMessages).not.toHaveBeenCalled();
    expect(mockAiSendMessage).not.toHaveBeenCalled();
  });
});

describe('useChatWithHistory deleteMessage（能力对齐 review R2）', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (axios.post as jest.Mock).mockResolvedValue({
      data: { data: { success: true } },
    });
  });

  // 测试用例: 删除成功 — 主进程端点调用 + 本地列表移除该行
  it('调用删除端点并同步移除本地行', async () => {
    const { result } = renderHook(() => useChatWithHistory('chat-del'));

    await act(async () => {
      await result.current.deleteMessage('a1');
    });

    // info 主进程单行删除端点（子节点由后端重挂父）
    expect(axios.post).toHaveBeenCalledWith(
      'http://localhost:13114/edge/ai/messages/delete',
      { messageId: 'a1' },
    );
    // info 本地列表同步移除该行（其余保留）
    expect(mockAiSetMessages).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'u1' }),
      expect.objectContaining({ id: 'u2' }),
      expect.objectContaining({ id: 'a2' }),
    ]);
  });

  // 测试用例: 端点失败 — 本地不同步（DB 真相未变）
  it('端点失败时本地不同步', async () => {
    (axios.post as jest.Mock).mockRejectedValue(new Error('network'));
    const { result } = renderHook(() => useChatWithHistory('chat-del'));

    await act(async () => {
      await result.current.deleteMessage('a1');
    });

    expect(axios.post).toHaveBeenCalled();
    expect(mockAiSetMessages).not.toHaveBeenCalled();
  });

  // 测试用例: 消息不存在 — 不发请求
  it('消息不存在时不发请求', async () => {
    const { result } = renderHook(() => useChatWithHistory('chat-del'));

    await act(async () => {
      await result.current.deleteMessage('not-exist');
    });

    expect(axios.post).not.toHaveBeenCalled();
  });
});
