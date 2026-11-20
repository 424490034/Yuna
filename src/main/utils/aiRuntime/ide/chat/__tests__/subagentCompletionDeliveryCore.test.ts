/**
 * subagentCompletionDeliveryCore 单测：完成通知投递决策真值表。
 */

import { resolveSubagentCompletionDelivery } from '../subagentCompletionDeliveryCore';

describe('resolveSubagentCompletionDelivery', () => {
  it('已投递任务不再重复投递（重启后去重依据）', () => {
    expect(
      resolveSubagentCompletionDelivery({
        completed: true,
        completionDelivered: true,
        hasWaiter: false,
        spawnerRunning: false,
      }),
    ).toEqual({ action: 'already-delivered', deliver: false });
  });

  it('步骤图子任务由步骤报告覆盖，不额外投递', () => {
    expect(
      resolveSubagentCompletionDelivery({
        completed: true,
        suppressCompletionNotice: true,
        hasWaiter: false,
        spawnerRunning: false,
      }),
    ).toEqual({ action: 'suppressed', deliver: false });
  });

  it('等待者已直接消费结果时跳过自动投递', () => {
    expect(
      resolveSubagentCompletionDelivery({
        completed: true,
        hasWaiter: true,
        spawnerRunning: false,
      }),
    ).toEqual({ action: 'wait-consumed', deliver: false });
  });

  it('父代理运行中优先入其输入队列', () => {
    expect(
      resolveSubagentCompletionDelivery({
        completed: true,
        hasWaiter: false,
        spawnerRunning: true,
      }),
    ).toEqual({ action: 'queue-spawner', deliver: true });
  });

  it('顶层会话按线程后续消息投递', () => {
    expect(
      resolveSubagentCompletionDelivery({
        completed: true,
        hasWaiter: false,
        spawnerRunning: false,
      }),
    ).toEqual({ action: 'thread-follow-up', deliver: true });
  });

  it('非完成/失败终态（停止）不投递完成通知', () => {
    expect(
      resolveSubagentCompletionDelivery({
        completed: false,
        stopped: true,
        hasWaiter: false,
        spawnerRunning: false,
      }),
    ).toEqual({ action: 'not-completed', deliver: false });
  });
});
