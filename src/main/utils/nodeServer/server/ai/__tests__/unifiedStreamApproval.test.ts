/**
 * @jest-environment node
 */
// info 统一流审批 HTTP 端点测试（/ai/stream/approval）
// info 覆盖：waiter 前缀兼容三体系匹配 / 全 miss 回落 registry / 参数校验
// info （与 IPC 通道 ai:tool-approval:respond 共用 resolveApprovalRespondPayload 决策函数）

// info mock approvalWaiter（notifyApprovalComplete 可控行为）
const mockNotify = jest.fn();

jest.mock(
  '../../../../aiRuntime/core/tools/approvalWaiter',
  () => ({
    notifyApprovalComplete: (...args: unknown[]) => mockNotify(...(args as [])),
  }),
);

// info mock logger（aiToolApproval 与 handler 共用）
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { handleUnifiedStreamApproval } from '../unifiedStreamApproval';
import {
  setApprovalRegistry,
  setContinueConversationHandler,
} from '../../../../../ipcRenderer/aiToolApproval';

// info continue-conversation handler 可控 mock（运行态恒存在，测试需注入贴近真实）
const mockContinue = jest.fn<Promise<boolean>, [unknown]>();

// info 构造 LogicFuncProps 请求体
const buildRequest = (body: {
  topicId?: string;
  approvalId?: string;
  approved?: boolean;
  reason?: string;
  updatedInput?: Record<string, unknown>;
}): Parameters<typeof handleUnifiedStreamApproval>[0] => {
  return {
    requestBody: {
      body,
    },
  } as unknown as Parameters<typeof handleUnifiedStreamApproval>[0];
};

describe('unifiedStreamApproval HTTP 端点（/ai/stream/approval）', () => {
  beforeEach(() => {
    mockNotify.mockReset();
    mockContinue.mockReset();
    // info 注入空 registry（默认 miss，便于断言回落）
    setApprovalRegistry({
      dispatch: jest.fn(() => false),
    });
    // info 注入默认"未命中"handler（模拟会话不存在），贴近运行态恒存在的事实
    mockContinue.mockResolvedValue(false);
    setContinueConversationHandler(
      mockContinue as unknown as Parameters<
        typeof setContinueConversationHandler
      >[0],
    );
  });

  // 测试用例: 精确命中 → 短路返回 ok + matched=waiter
  it('waiter 精确命中时短路返回', async () => {
    mockNotify.mockImplementation(
      (topicId: unknown) => topicId === 'edge:smoke-1',
    );

    const response = await handleUnifiedStreamApproval(
      buildRequest({
        topicId: 'edge:smoke-1',
        approvalId: 'ap-1',
        approved: true,
      }),
    );

    expect(response.data.ok).toBe(true);
    expect(response.data.matched).toBe('waiter');
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith(
      'edge:smoke-1',
      expect.objectContaining({ approved: true }),
    );
  });

  // 测试用例: 裸 chatId 回退 edge: 前缀命中（渲染端传裸 id，waiter key 带 edge: 前缀）
  it('裸 chatId 回退 edge: 前缀变体命中', async () => {
    mockNotify.mockImplementation((topicId: unknown) => topicId === 'edge:s1');

    const response = await handleUnifiedStreamApproval(
      buildRequest({ topicId: 's1', approvalId: 'ap-2', approved: true }),
    );

    expect(response.data.ok).toBe(true);
    expect(mockNotify.mock.calls.map((call) => call[0])).toEqual([
      's1',
      'edge:s1',
    ]);
  });

  // 测试用例: 全 miss 回落 registry dispatch（agent-session 审批语义保持）
  it('waiter 全 miss 时回落 registry dispatch', async () => {
    const dispatchSpy = jest.fn(() => true);
    setApprovalRegistry({ dispatch: dispatchSpy });
    mockNotify.mockReturnValue(false);

    const response = await handleUnifiedStreamApproval(
      buildRequest({
        topicId: 'agent-session:session-x',
        approvalId: 'ap-3',
        approved: false,
        reason: '用户拒绝',
      }),
    );

    expect(response.data.ok).toBe(true);
    expect(response.data.matched).toBe('registry');
    expect(mockNotify).toHaveBeenCalledTimes(3);
    expect(dispatchSpy).toHaveBeenCalledWith(
      'ap-3',
      expect.objectContaining({ approved: false, reason: '用户拒绝' }),
    );
  });

  // 测试用例: 全 miss 且无 registry → ok=false + matched=none
  it('waiter 与 registry 均 miss 时返回 ok=false', async () => {
    mockNotify.mockReturnValue(false);

    const response = await handleUnifiedStreamApproval(
      buildRequest({ topicId: 'edge:none', approvalId: 'ap-4', approved: true }),
    );

    expect(response.data.ok).toBe(false);
    expect(response.data.matched).toBe('none');
  });

  // 测试用例: 路径 2 未命中（会话不存在，handler 返回 false）→ 不得静默成功，返回 none
  it('continueConversation 未命中时返回 ok=false（未知审批不得被兜底吞掉）', async () => {
    mockNotify.mockReturnValue(false);
    mockContinue.mockResolvedValue(false);

    const response = await handleUnifiedStreamApproval(
      buildRequest({
        topicId: 'edge:non-existent-topic',
        approvalId: 'ap-unknown',
        approved: true,
      }),
    );

    expect(response.data.ok).toBe(false);
    expect(response.data.matched).toBe('none');
    expect(mockContinue).toHaveBeenCalledTimes(1);
  });

  // 测试用例: 路径 2 命中（handler 返回 true）→ ok=true + matched=conversation
  it('continueConversation 命中时返回 matched=conversation', async () => {
    mockNotify.mockReturnValue(false);
    mockContinue.mockResolvedValue(true);

    const response = await handleUnifiedStreamApproval(
      buildRequest({
        topicId: 'edge:real-topic',
        approvalId: 'ap-5',
        approved: true,
      }),
    );

    expect(response.data.ok).toBe(true);
    expect(response.data.matched).toBe('conversation');
  });

  // 测试用例: 参数校验 — 缺 approvalId 或 approved 非布尔 → 直接拒绝
  it('缺少 approvalId 时返回参数错误', async () => {
    const response = await handleUnifiedStreamApproval(
      buildRequest({ topicId: 'edge:smoke-1', approved: true }),
    );

    expect(response.data.ok).toBe(false);
    expect(mockNotify).not.toHaveBeenCalled();
  });
});
