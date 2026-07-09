export type AIKKGuardianState = 'healthy' | 'degraded' | 'unresponsive' | 'disabled' | 'unknown';

export interface AIKKGuardianDiagnostic {
  /** 守护观测是否启用 */
  enabled: boolean;
  /** 守护健康状态 */
  state: AIKKGuardianState;
  /** 连续失败次数 */
  consecutiveFailures: number;
  /** 最近检查时间 */
  lastCheckAt: number | null;
  /** 最近健康时间 */
  lastHealthyAt: number | null;
  /** 最近错误时间 */
  lastErrorAt: number | null;
  /** 最近错误信息 */
  lastError: string | null;
  /** 重启被抑制总次数 */
  restartSuppressedTotal: number | null;
  /** 重启执行总次数 */
  restartExecutedTotal: number | null;
  /** 重启熔断结束时间 */
  restartCircuitOpenUntil: number | null;
  /** 健康状态原因 */
  healthReasons: string[];
  /** 守护逻辑归属 */
  managedBy: 'GatewayManager';
}
