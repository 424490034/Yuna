// 待定位的任务编号：从消息徽标跳到任务板时，任务板可能尚未挂载，先暂存到这里
let pendingTaskId = ''

// 记下待定位的任务编号：任务板挂载后读取
export function rememberTeamTaskFocus(taskId: string): void {
  pendingTaskId = taskId
}

// 取出并清空待定位的任务编号（任务板挂载时调用）
export function takeTeamTaskFocus(): string {
  // 先记下要返回的编号再清空，避免读到空串
  const taskId = pendingTaskId
  pendingTaskId = ''
  return taskId
}
