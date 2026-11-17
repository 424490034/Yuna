/**
 * onebotApprovalBridge 单测：卡片注册、重叠拒绝、审批/回答回填、非授权与超时拒绝。
 */

import {
  createApprovalBridge,
  type ApprovalBridgeDeps,
} from '../onebotApprovalBridge';

/** 构造桥接与依赖替身 */
function makeBridge(overrides: Partial<ApprovalBridgeDeps> = {}) {
  // info 卡片发送替身
  const sendCard = jest.fn(async (_chatId: string, _text: string) => undefined);
  // info RPC 回填替身
  const respond = jest.fn(async (_action: string, _args: unknown[]) => ({ ok: true }));
  const bridge = createApprovalBridge({
    sendCard,
    respond,
    now: () => 1_000,
    timeoutMs: 300_000,
    ...overrides,
  });
  return { bridge, sendCard, respond };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('onebotApprovalBridge 注册与卡片', () => {
  it('审批注册后发送含工具名与指令的卡片', async () => {
    const { bridge, sendCard } = makeBridge();

    const status = await bridge.register({
      type: 'tool_approval',
      chatId: 'group:1',
      approvalId: 'ap-1',
      toolName: 'bash',
      summary: 'rm -rf build',
    });

    expect(status).toBe('pending');
    expect(sendCard).toHaveBeenCalledWith(
      'group:1',
      expect.stringContaining('[审批] 工具 bash 请求执行'),
    );
    expect(sendCard.mock.calls[0][1]).toContain('/approve');
    expect(sendCard.mock.calls[0][1]).toContain('/deny');
  });

  it('提问注册后发送含问题与回答指令的卡片', async () => {
    const { bridge, sendCard } = makeBridge();

    await bridge.register({
      type: 'user_input',
      chatId: 'private:2',
      requestId: 'ui-1',
      question: '请选择部署环境',
    });

    expect(sendCard.mock.calls[0][1]).toContain('[提问] 请选择部署环境');
    expect(sendCard.mock.calls[0][1]).toContain('/answer');
  });

  it('同会话已有 pending 时拒绝重叠并提示', async () => {
    const { bridge, sendCard, respond } = makeBridge();
    await bridge.register({
      type: 'tool_approval',
      chatId: 'group:1',
      approvalId: 'ap-1',
      toolName: 'bash',
    });

    const status = await bridge.register({
      type: 'user_input',
      chatId: 'group:1',
      requestId: 'ui-1',
      question: '继续吗',
    });

    expect(status).toBe('rejected_overlap');
    expect(respond).toHaveBeenCalledWith('agent:userInputRespond', [
      { requestId: 'ui-1', aborted: true },
    ]);
    expect(sendCard.mock.calls.at(-1)?.[1]).toContain('已有待处理');
  });

  it('同一 approvalId 重复注册幂等：不自动拒绝且重发卡片', async () => {
    const { bridge, sendCard, respond } = makeBridge();
    const request = {
      type: 'tool_approval' as const,
      chatId: 'group:1',
      approvalId: 'ap-1',
      toolName: 'bash',
    };

    expect(await bridge.register(request)).toBe('pending');
    expect(await bridge.register(request)).toBe('pending');

    expect(respond).not.toHaveBeenCalled();
    expect(sendCard).toHaveBeenCalledTimes(2);
    expect(bridge.hasPending('group:1')).toBe(true);
  });

  it('不同 approvalId 才按重叠拒绝', async () => {
    const { bridge, respond } = makeBridge();
    await bridge.register({
      type: 'tool_approval',
      chatId: 'group:1',
      approvalId: 'ap-1',
      toolName: 'bash',
    });

    const status = await bridge.register({
      type: 'tool_approval',
      chatId: 'group:1',
      approvalId: 'ap-2',
      toolName: 'bash',
    });

    expect(status).toBe('rejected_overlap');
    expect(respond).toHaveBeenCalledWith('agent:toolApprovalRespond', [
      { approvalId: 'ap-2', approved: false },
    ]);
  });
});

describe('onebotApprovalBridge 待处理查询', () => {
  it('hasPending 随注册与回复状态变化', async () => {
    const { bridge } = makeBridge();

    expect(bridge.hasPending('group:1')).toBe(false);

    await bridge.register({
      type: 'tool_approval',
      chatId: 'group:1',
      approvalId: 'ap-1',
      toolName: 'bash',
    });
    expect(bridge.hasPending('group:1')).toBe(true);
    expect(bridge.hasPending('group:2')).toBe(false);

    await bridge.resolveReply('group:1', '1', '/approve', 'owner');
    expect(bridge.hasPending('group:1')).toBe(false);
  });
});

describe('onebotApprovalBridge 回复回填', () => {
  it('/approve 回填审批通过', async () => {
    const { bridge, respond } = makeBridge();
    await bridge.register({
      type: 'tool_approval',
      chatId: 'group:1',
      approvalId: 'ap-1',
      toolName: 'bash',
    });

    const result = await bridge.resolveReply('group:1', 'u-owner', '/approve', 'owner');

    expect(result.handled).toBe(true);
    expect(result.reply).toContain('已批准');
    expect(respond).toHaveBeenCalledWith('agent:toolApprovalRespond', [
      { approvalId: 'ap-1', approved: true },
    ]);
  });

  it('/deny 回填审批拒绝', async () => {
    const { bridge, respond } = makeBridge();
    await bridge.register({
      type: 'tool_approval',
      chatId: 'group:1',
      approvalId: 'ap-2',
      toolName: 'bash',
    });

    const result = await bridge.resolveReply('group:1', 'u-admin', '/deny', 'admin');

    expect(result.handled).toBe(true);
    expect(result.reply).toContain('已拒绝');
    expect(respond).toHaveBeenCalledWith('agent:toolApprovalRespond', [
      { approvalId: 'ap-2', approved: false },
    ]);
  });

  it('/answer 回填用户输入并保留问题 id', async () => {
    const { bridge, respond } = makeBridge();
    await bridge.register({
      type: 'user_input',
      chatId: 'private:2',
      requestId: 'ui-2',
      question: '选择环境',
      questionId: 'q1',
    });

    const result = await bridge.resolveReply(
      'private:2',
      'u-owner',
      '/answer 生产',
      'owner',
    );

    expect(result.handled).toBe(true);
    expect(result.reply).toContain('已收到回答');
    expect(respond).toHaveBeenCalledWith('agent:userInputRespond', [
      { requestId: 'ui-2', data: { q1: '生产' } },
    ]);
  });

  it('/answer 回填计划提问', async () => {
    const { bridge, respond } = makeBridge();
    await bridge.register({
      type: 'plan_question',
      chatId: 'group:3',
      requestId: 'pq-1',
      question: '是否继续',
    });

    const result = await bridge.resolveReply(
      'group:3',
      'u-admin',
      '/answer 继续',
      'admin',
    );

    expect(result.handled).toBe(true);
    expect(respond).toHaveBeenCalledWith('plan:toolQuestionRespond', [
      { requestId: 'pq-1', answerText: '继续' },
    ]);
  });

  it('非授权用户回复无权限且不消费 pending', async () => {
    const { bridge, sendCard, respond } = makeBridge();
    await bridge.register({
      type: 'tool_approval',
      chatId: 'group:1',
      approvalId: 'ap-3',
      toolName: 'bash',
    });

    const denied = await bridge.resolveReply('group:1', 'u-guest', '/approve', 'guest');

    expect(denied.handled).toBe(true);
    expect(denied.reply).toContain('无权限');
    expect(respond).not.toHaveBeenCalled();

    const approved = await bridge.resolveReply('group:1', 'u-owner', '/approve', 'owner');
    expect(approved.reply).toContain('已批准');
    expect(sendCard).toHaveBeenCalled();
  });

  it('无 pending 时指令接管并提示当前无待处理审批', async () => {
    const { bridge, respond } = makeBridge();

    const result = await bridge.resolveReply('group:9', 'u-owner', '/approve', 'owner');

    expect(result.handled).toBe(true);
    expect(result.reply).toContain('当前无待处理审批');
    expect(respond).not.toHaveBeenCalled();
  });

  it('回填返回 ok:false 时提示未生效且清理 pending', async () => {
    const respond = jest.fn(async () => ({ ok: false }));
    const { bridge } = makeBridge({ respond });
    await bridge.register({
      type: 'tool_approval',
      chatId: 'group:1',
      approvalId: 'ap-fail',
      toolName: 'bash',
    });

    const result = await bridge.resolveReply('group:1', 'u-owner', '/approve', 'owner');

    expect(result.handled).toBe(true);
    expect(result.reply).toContain('操作未生效或已过期');
    expect(bridge.hasPending('group:1')).toBe(false);
    expect(respond).toHaveBeenCalledWith('agent:toolApprovalRespond', [
      { approvalId: 'ap-fail', approved: true },
    ]);
  });

  it('指令与 pending 类型不匹配时提示正确指令', async () => {
    const { bridge, respond } = makeBridge();
    await bridge.register({
      type: 'user_input',
      chatId: 'group:1',
      requestId: 'ui-3',
      question: '选择环境',
    });

    const result = await bridge.resolveReply('group:1', 'u-owner', '/approve', 'owner');

    expect(result.handled).toBe(true);
    expect(result.reply).toContain('/answer');
    expect(respond).not.toHaveBeenCalled();
  });
});

describe('onebotApprovalBridge 超时', () => {
  it('超时自动拒绝并清理 pending', async () => {
    const { bridge, sendCard, respond } = makeBridge();

    await bridge.register({
      type: 'tool_approval',
      chatId: 'group:1',
      approvalId: 'ap-4',
      toolName: 'bash',
    });

    await jest.advanceTimersByTimeAsync(300_000);

    expect(respond).toHaveBeenCalledWith('agent:toolApprovalRespond', [
      { approvalId: 'ap-4', approved: false },
    ]);
    expect(sendCard.mock.calls.at(-1)?.[1]).toContain('超时');

    const result = await bridge.resolveReply('group:1', 'u-owner', '/approve', 'owner');
    expect(result.handled).toBe(true);
    expect(result.reply).toContain('当前无待处理审批');
  });
});

describe('onebotApprovalBridge 销毁', () => {
  it('dispose 时对全部 pending 回填拒绝', async () => {
    const { bridge, respond } = makeBridge();
    await bridge.register({
      type: 'tool_approval',
      chatId: 'group:1',
      approvalId: 'ap-dispose',
      toolName: 'bash',
    });
    await bridge.register({
      type: 'user_input',
      chatId: 'private:2',
      requestId: 'ui-dispose',
      question: '继续吗',
    });

    await bridge.dispose();

    expect(respond).toHaveBeenCalledWith('agent:toolApprovalRespond', [
      { approvalId: 'ap-dispose', approved: false },
    ]);
    expect(respond).toHaveBeenCalledWith('agent:userInputRespond', [
      { requestId: 'ui-dispose', aborted: true },
    ]);
    expect(bridge.hasPending('group:1')).toBe(false);
    expect(bridge.hasPending('private:2')).toBe(false);
  });
});
