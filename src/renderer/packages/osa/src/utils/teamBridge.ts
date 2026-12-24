// preload 在 window.electron.saTeam 上暴露的团队任务通道（IPC，非 HTTP 长连接）
export interface TeamTaskBridge {
  // 调用 team.* 动作，返回原始响应（由各调用方按动作声明响应形状）
  invoke: (action: string, env: unknown) => Promise<unknown>
  // 订阅本团队事件帧；返回取消订阅函数
  subscribe?: (listener: (frame: unknown) => void) => () => void
}

// 读取当前窗口的团队任务 IPC 桥（普通网页或旧 preload 可能没有）
export function getTeamTaskBridge(): TeamTaskBridge | undefined {
  return (window as unknown as { electron?: { saTeam?: TeamTaskBridge } }).electron?.saTeam
}
