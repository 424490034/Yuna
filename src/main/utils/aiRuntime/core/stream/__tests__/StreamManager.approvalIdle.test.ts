/**
 * @jest-environment node
 */
// info P1-F: StreamManager 审批空闲超时（approvalIdleTimeoutMs）单元测试
// info 覆盖:进入 awaiting-approval 启动定时器 / 收到新审批事件重置 / 超时自动 abort /
//   resume/abort 离开状态时清除定时器 / onStop 清理

// info mock logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock topic（abort 内部对 agent-session topic 会委托 runtime，避免触发）
jest.mock('../../../agentSession/topic', () => ({
  isAgentSessionTopic: jest.fn(() => false),
  extractAgentSessionId: jest.fn(() => ''),
}));

import { StreamManager, APPROVAL_IDLE_TIMEOUT_MS } from '../StreamManager';
import type { StreamListener } from '../types';

// info 创建 mock listener
const createListener = (id: string): StreamListener => ({
  id,
  kind: 'ipc',
  onChunk: jest.fn(),
  onDone: jest.fn(),
  onPaused: jest.fn(),
  onError: jest.fn(),
  isAlive: jest.fn(() => true),
});

// info P1-F: 验证导出的默认常量值为 2 小时
describe('APPROVAL_IDLE_TIMEOUT_MS 常量', () => {
  it('默认值为 2 小时（7200000ms）', () => {
    expect(APPROVAL_IDLE_TIMEOUT_MS).toBe(2 * 60 * 60 * 1000);
  });
});

describe('StreamManager 审批空闲超时', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // info 测试用例 1: 进入 awaiting-approval 启动定时器，超时后自动 abort
  it('超时后自动 abort 流（reason: approval-idle-timeout）', async () => {
    // info 注入 1000ms 短超时，便于测试
    const manager = new StreamManager({ approvalIdleTimeoutMs: 1000 });
    const listener = createListener('l1');
    manager.addListener('topic-timeout', listener);

    // info 构造 streaming 流 + execution
    manager.createStream('topic-timeout');
    manager.createExecution('topic-timeout', 'exec-1');
    manager.updateStatus('topic-timeout', 'streaming');

    // info 触发审批请求 -> 进入 awaiting-approval，启动定时器
    await manager.broadcastApprovalRequest(
      'topic-timeout',
      'exec-1',
      'approval-1',
      'tool-call-1',
      'test-tool',
    );

    // info 此时流应为 awaiting-approval
    expect(manager.inspect('topic-timeout')?.status).toBe('awaiting-approval');

    // info 推进时间超过超时
    jest.advanceTimersByTime(1500);

    // info 超时后流应被 abort（status 翻转为 aborted）
    expect(manager.inspect('topic-timeout')?.status).toBe('aborted');
    // info execution 的 abortController 应已触发
    const exec = manager.getStream('topic-timeout')?.executions.get('exec-1');
    expect(exec?.abortController.signal.aborted).toBe(true);
    // info listener 应收到 onPaused（broadcastPaused 是 abort 后由调用方触发的，此处仅验证 abort 翻转）
    // info 注意：abort 本身不直接调用 broadcastPaused，仅翻转状态 + abort signal
  });

  // info 测试用例 2: 收到新的审批事件时重置定时器
  it('收到新的审批请求时重置定时器', async () => {
    const manager = new StreamManager({ approvalIdleTimeoutMs: 1000 });
    const listener = createListener('l1');
    manager.addListener('topic-reset', listener);

    manager.createStream('topic-reset');
    manager.createExecution('topic-reset', 'exec-1');
    manager.updateStatus('topic-reset', 'streaming');

    // info 第一次审批请求
    await manager.broadcastApprovalRequest(
      'topic-reset',
      'exec-1',
      'approval-1',
      'tool-call-1',
      'test-tool',
    );

    // info 推进 800ms（接近但未超时）
    jest.advanceTimersByTime(800);

    // info 流仍应为 awaiting-approval（未超时）
    expect(manager.inspect('topic-reset')?.status).toBe('awaiting-approval');

    // info 第二次审批请求（重置定时器）
    await manager.broadcastApprovalRequest(
      'topic-reset',
      'exec-1',
      'approval-2',
      'tool-call-2',
      'test-tool-2',
    );

    // info 再推进 800ms（从第一次算起已 1600ms，但从重置算起仅 800ms）
    jest.advanceTimersByTime(800);

    // info 由于重置，流仍应为 awaiting-approval（未超时）
    expect(manager.inspect('topic-reset')?.status).toBe('awaiting-approval');

    // info 再推进 300ms（累计从重置算起 1100ms > 1000ms）
    jest.advanceTimersByTime(300);

    // info 超时触发 abort
    expect(manager.inspect('topic-reset')?.status).toBe('aborted');
  });

  // info 测试用例 3: resumeStream 离开 awaiting-approval 时清除定时器
  it('resumeStream 清除定时器，不触发超时 abort', async () => {
    const manager = new StreamManager({ approvalIdleTimeoutMs: 1000 });
    const listener = createListener('l1');
    manager.addListener('topic-resume', listener);

    manager.createStream('topic-resume');
    manager.createExecution('topic-resume', 'exec-1');
    manager.updateStatus('topic-resume', 'streaming');

    // info 进入 awaiting-approval
    await manager.broadcastApprovalRequest(
      'topic-resume',
      'exec-1',
      'approval-1',
      'tool-call-1',
      'test-tool',
    );

    // info resume -> 离开 awaiting-approval，清除定时器
    manager.resumeStream('topic-resume', 'exec-1');
    expect(manager.inspect('topic-resume')?.status).toBe('streaming');

    // info 推进远超超时时间
    jest.advanceTimersByTime(5000);

    // info 流仍应为 streaming（定时器已清除，未触发 abort）
    expect(manager.inspect('topic-resume')?.status).toBe('streaming');
  });

  // info 测试用例 4: resumeStream 离开 awaiting-approval 后定时器不触发
  // info 注：abort() 对 awaiting-approval 状态是 no-op（现有行为，不在 P1-F 改动范围），
  //   用户取消 awaiting-approval 流的正当途径是先 resume 再 abort，或等待审批超时
  it('resumeStream 后再手动 abort，定时器已清除不重复触发', async () => {
    const manager = new StreamManager({ approvalIdleTimeoutMs: 1000 });
    const listener = createListener('l1');
    manager.addListener('topic-resume-abort', listener);

    manager.createStream('topic-resume-abort');
    manager.createExecution('topic-resume-abort', 'exec-1');
    manager.updateStatus('topic-resume-abort', 'streaming');

    // info 进入 awaiting-approval
    await manager.broadcastApprovalRequest(
      'topic-resume-abort',
      'exec-1',
      'approval-1',
      'tool-call-1',
      'test-tool',
    );

    // info resume -> 离开 awaiting-approval，清除定时器
    manager.resumeStream('topic-resume-abort', 'exec-1');
    expect(manager.inspect('topic-resume-abort')?.status).toBe('streaming');

    // info 现在手动 abort（streaming 状态下 abort 有效）
    manager.abort('topic-resume-abort', 'user-requested');
    expect(manager.inspect('topic-resume-abort')?.status).toBe('aborted');

    // info 推进远超超时时间
    jest.advanceTimersByTime(5000);

    // info 流仍为 aborted（定时器已在 resume 时清除，未重复触发）
    expect(manager.inspect('topic-resume-abort')?.status).toBe('aborted');
  });

  // info 测试用例 5: 默认配置（未注入 approvalIdleTimeoutMs）使用 2 小时常量
  it('默认配置使用 2 小时超时（不立即触发）', async () => {
    const manager = new StreamManager();
    const listener = createListener('l1');
    manager.addListener('topic-default', listener);

    manager.createStream('topic-default');
    manager.createExecution('topic-default', 'exec-1');
    manager.updateStatus('topic-default', 'streaming');

    await manager.broadcastApprovalRequest(
      'topic-default',
      'exec-1',
      'approval-1',
      'tool-call-1',
      'test-tool',
    );

    // info 推进 1 小时（小于 2 小时）
    jest.advanceTimersByTime(60 * 60 * 1000);

    // info 流仍应为 awaiting-approval
    expect(manager.inspect('topic-default')?.status).toBe('awaiting-approval');
  });

  // info 测试用例 6: onStop 清除所有审批定时器
  it('onStop 清除所有审批定时器', async () => {
    const manager = new StreamManager({ approvalIdleTimeoutMs: 1000 });
    const listener = createListener('l1');
    manager.addListener('topic-stop', listener);

    manager.createStream('topic-stop');
    manager.createExecution('topic-stop', 'exec-1');
    manager.updateStatus('topic-stop', 'streaming');

    await manager.broadcastApprovalRequest(
      'topic-stop',
      'exec-1',
      'approval-1',
      'tool-call-1',
      'test-tool',
    );

    // info onStop 应清除所有定时器并 abort 所有流
    await manager.onStop();

    // info 推进远超超时时间
    jest.advanceTimersByTime(5000);

    // info onStop 后流已清空，定时器不应触发任何异常
    expect(manager.activeCount).toBe(0);
  });

  // info 测试用例 7: 超时触发的 abort 中 listener 收到 onPaused
  it('超时 abort 后 broadcastPaused 通知 listener', async () => {
    const manager = new StreamManager({ approvalIdleTimeoutMs: 1000 });
    const listener = createListener('l1');
    manager.addListener('topic-notify', listener);

    manager.createStream('topic-notify');
    manager.createExecution('topic-notify', 'exec-1');
    manager.updateStatus('topic-notify', 'streaming');

    await manager.broadcastApprovalRequest(
      'topic-notify',
      'exec-1',
      'approval-1',
      'tool-call-1',
      'test-tool',
    );

    // info 超时触发 abort
    jest.advanceTimersByTime(1500);

    // info 手动调用 broadcastPaused（模拟 abort 后由调用方广播）
    // info abort 翻转 status + abortController.abort，调用方监听 abort 信号后调用 broadcastPaused
    await manager.broadcastPaused('topic-notify', {
      topicId: 'topic-notify',
      executionId: 'exec-1',
      finalMessage: { role: 'assistant', content: '' },
    });

    // info listener 应收到 onPaused
    expect(listener.onPaused).toHaveBeenCalledTimes(1);
  });

  // info 测试用例 8: broadcastPaused 清除审批空闲定时器
  // info 场景：awaiting-approval 期间调用 broadcastPaused 离开状态，定时器应被清除
  // info 验证：通过访问内部定时器映射确认被清除，且推进时间后无额外副作用
  it('broadcastPaused 清除审批空闲定时器', async () => {
    const manager = new StreamManager({ approvalIdleTimeoutMs: 1000 });
    const listener = createListener('l1');
    manager.addListener('topic-paused-clear', listener);

    manager.createStream('topic-paused-clear');
    manager.createExecution('topic-paused-clear', 'exec-1');
    manager.updateStatus('topic-paused-clear', 'streaming');

    // info 进入 awaiting-approval，启动定时器
    await manager.broadcastApprovalRequest(
      'topic-paused-clear',
      'exec-1',
      'approval-1',
      'tool-call-1',
      'test-tool',
    );

    // info 通过内部映射确认定时器已设置
    const timersBefore = (
      manager as unknown as {
        approvalIdleTimers: Map<string, NodeJS.Timeout>;
      }
    ).approvalIdleTimers;
    expect(timersBefore.has('topic-paused-clear')).toBe(true);

    // info 调用 broadcastPaused 离开 awaiting-approval
    await manager.broadcastPaused('topic-paused-clear', {
      topicId: 'topic-paused-clear',
      executionId: 'exec-1',
      finalMessage: { role: 'assistant', content: '' },
    });

    // info 定时器应被清除
    expect(timersBefore.has('topic-paused-clear')).toBe(false);

    // info 推进时间超过超时，确认无额外副作用
    jest.advanceTimersByTime(1500);

    // info 流状态仍为 aborted（由 broadcastPaused 设置，定时器未再触发）
    expect(manager.inspect('topic-paused-clear')?.status).toBe('aborted');
  });

  // info 测试用例 9: broadcastError 清除审批空闲定时器
  // info 场景：awaiting-approval 期间调用 broadcastError 离开状态，定时器应被清除
  it('broadcastError 清除审批空闲定时器', async () => {
    const manager = new StreamManager({ approvalIdleTimeoutMs: 1000 });
    const listener = createListener('l1');
    manager.addListener('topic-error-clear', listener);

    manager.createStream('topic-error-clear');
    manager.createExecution('topic-error-clear', 'exec-1');
    manager.updateStatus('topic-error-clear', 'streaming');

    // info 进入 awaiting-approval
    await manager.broadcastApprovalRequest(
      'topic-error-clear',
      'exec-1',
      'approval-1',
      'tool-call-1',
      'test-tool',
    );

    const timers = (
      manager as unknown as {
        approvalIdleTimers: Map<string, NodeJS.Timeout>;
      }
    ).approvalIdleTimers;
    expect(timers.has('topic-error-clear')).toBe(true);

    // info 调用 broadcastError 离开 awaiting-approval
    await manager.broadcastError('topic-error-clear', {
      topicId: 'topic-error-clear',
      executionId: 'exec-1',
      error: new Error('test error'),
    });

    // info 定时器应被清除（通过 runTerminalLifecycle -> clearApprovalIdleTimeout）
    expect(timers.has('topic-error-clear')).toBe(false);

    // info 推进时间超过超时，确认无额外副作用
    jest.advanceTimersByTime(1500);

    // info 流状态为 error（由 broadcastError 设置，定时器未再触发）
    expect(manager.inspect('topic-error-clear')?.status).toBe('error');
  });
});
