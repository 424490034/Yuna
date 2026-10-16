// info 运行时重启可用性判定：回合进行中禁止重启（需先停止），其余可重启
// info 供会话头重启按钮的禁用/提示使用

// info 重启可用性
export interface RestartAvailability {
  // info 是否允许重启
  allowed: boolean;
  // info 不允许时的原因
  reason?: string;
}

// info 判定运行时重启可用性
export function evaluateRuntimeRestart(input: { turnActive: boolean }): RestartAvailability {
  if (input.turnActive) {
    return { allowed: false, reason: 'turn_active' };
  }
  return { allowed: true };
}
