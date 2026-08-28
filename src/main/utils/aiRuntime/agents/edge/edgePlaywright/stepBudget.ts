// info stepBudget：任务步数预算清理判定（供 agentLoop 与测试复用，零重依赖）
// info 对齐 VS Code onDidDisposeSession 语义：资源/预算只在任务终点释放；
// info 审批挂起（tool-approval-request）时任务未完成，须保留预算供 continueConversation 恢复

// info 判断任务是否真正结束（决定是否清理累计步数预算）
// info @param stepLimitReached 是否达到步数上限终止
// info @param finishReason SDK 流结束原因（stop=模型最终回答 / length=截断）
// info @param sawApprovalRequest 本轮是否触发需用户确认的审批挂起
// info @returns true 表示任务已终止、应清理步数预算；false 表示保留
export function shouldResetStepBudget(
  stepLimitReached: boolean,
  finishReason: string,
  sawApprovalRequest: boolean,
): boolean {
  // info 步数上限终止或模型最终回答（stop/length）= 任务终点 → 清理
  if (stepLimitReached || finishReason === 'stop' || finishReason === 'length') {
    return true;
  }
  // info 其余结束（tool-calls/error 等）：仅非审批挂起时才视为任务终止
  return !sawApprovalRequest;
}
