export const GATEWAY_HEARTBEAT_INTERVAL_MS = 60_000;
export const GATEWAY_HEARTBEAT_TIMEOUT_MS = 30_000;
export const GATEWAY_HEARTBEAT_MAX_MISSES = 4;
// 90s 无存活信号即触发 deadline 验证探针：心跳间隔 60s，容忍一次 pong 丢失，
// 连续两次心跳无响应（事件循环阻塞/假死）在 ~95s（deadline + 探针超时）完成判死重启
export const GATEWAY_LIVENESS_DEADLINE_MS = 90_000;
export const GATEWAY_CONTROL_PROBE_TIMEOUT_MS = 5_000;
// OpenClaw 会输出压缩生命周期诊断日志。缺失 end 诊断时不能无限期抑制真实恢复
export const GATEWAY_COMPACTION_RECOVERY_GRACE_MS = 5 * 60_000;

// 判死后留给自有 Gateway 进程的冷启动宽限：固定 180s（实测打包环境 bootstrap 最大约 144s），
// 不随 liveness deadline 收紧而减半，避免启动宽限与 ready 探测预算叠加后余量不足
const MANAGED_GATEWAY_BOOTSTRAP_ALLOWANCE_MS = 180_000;
const GATEWAY_READY_PROBE_BUDGET_MS = [1_500, 3_000, 5_000, 8_000, 12_000, 30_000].reduce(
  (total, delay) => total + delay,
  0,
);

// 预算 = liveness deadline + 托管进程启动宽限 + deadline 验证 RPC + 全部 ready 探测
// 刻意不采用更长的冷启动重试上限：整段预算内保持 IPC prompt 可避免掩盖真实宕机
export const ACP_ACCEPTED_PROMPT_RECOVERY_GRACE_MS = 60_000 * Math.ceil((
  GATEWAY_LIVENESS_DEADLINE_MS
  + MANAGED_GATEWAY_BOOTSTRAP_ALLOWANCE_MS
  + GATEWAY_CONTROL_PROBE_TIMEOUT_MS
  + GATEWAY_READY_PROBE_BUDGET_MS
) / 60_000
);

export const OPENCLAW_ACP_RECOVERY_GRACE_ENV = 'OPENCLAW_ACP_ACCEPTED_PROMPT_RECOVERY_GRACE_MS';
