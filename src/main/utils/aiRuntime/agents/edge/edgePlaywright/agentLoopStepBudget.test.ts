// info agentLoop 步数预算清理判定单测：验证任务终点 vs 审批挂起的预算保留语义
// info 对齐 VS Code onDidDisposeSession：预算只在任务真正结束（完成/终止）时释放；
// info 审批挂起（tool-approval-request）时保留累计步数，防止 continue 每轮重置绕过 50 步上限。

import { shouldResetStepBudget } from './stepBudget';

describe('shouldResetStepBudget（步数预算清理判定）', () => {
  test('步数上限终止时清理预算（任务终止）', () => {
    expect(shouldResetStepBudget(true, '', false)).toBe(true);
    expect(shouldResetStepBudget(true, '', true)).toBe(true);
  });

  test('模型最终回答（stop）或截断（length）时清理预算（任务完成）', () => {
    expect(shouldResetStepBudget(false, 'stop', false)).toBe(true);
    expect(shouldResetStepBudget(false, 'length', false)).toBe(true);
  });

  test('审批挂起（tool-approval-request）时保留预算，供 continueConversation 恢复继续', () => {
    // info 审批挂起：finishReason 非 stop/length（如 tool-calls），且本轮触发过审批 → 保留
    expect(shouldResetStepBudget(false, 'tool-calls', true)).toBe(false);
  });

  test('非审批挂起的其他结束（如 tool-calls 正常执行完毕）清理预算', () => {
    expect(shouldResetStepBudget(false, 'tool-calls', false)).toBe(true);
  });

  test('异常结束（error）非审批挂起时清理预算', () => {
    expect(shouldResetStepBudget(false, 'error', false)).toBe(true);
  });
});
