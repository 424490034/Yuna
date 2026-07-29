export type GatewayStderrClassification = {
  level: 'drop' | 'debug' | 'info' | 'warn';
  normalized: string;
};

const MAX_STDERR_LINES = 120;

export function classifyGatewayStderrMessage(message: string): GatewayStderrClassification {
  const msg = message.trim();
  if (!msg) {
    return { level: 'drop', normalized: msg };
  }

  // startup trace 行：如 "startup trace: gateway 1500ms total=3000ms"，降为 info 级别
  if (/^startup trace:\s+\S+\s+\d+ms\s+total=\d+ms/.test(msg)) {
    return { level: 'info', normalized: msg };
  }

  // Known noisy lines that are not actionable for Gateway lifecycle debugging.
  if (msg.includes('openclaw-control-ui') && msg.includes('token_mismatch')) {
    return { level: 'drop', normalized: msg };
  }
  if (msg.includes('closed before connect') && msg.includes('token mismatch')) {
    return { level: 'drop', normalized: msg };
  }
  if (msg.includes('[ws] closed before connect') && msg.includes('code=1005')) {
    return { level: 'debug', normalized: msg };
  }
  // code=1006 包含 ws_upgrade 的行降为 debug
  if (msg.includes('code=1006') && msg.includes('ws_upgrade')) {
    return { level: 'debug', normalized: msg };
  }
  if (msg.includes('security warning: dangerous config flags enabled')) {
    return { level: 'debug', normalized: msg };
  }

  // Downgrade frequent non-fatal noise.
  if (msg.includes('ExperimentalWarning')) return { level: 'debug', normalized: msg };
  if (msg.includes('DeprecationWarning')) return { level: 'debug', normalized: msg };
  if (msg.includes('Debugger attached')) return { level: 'debug', normalized: msg };

  // Electron restricts NODE_OPTIONS in packaged apps; this is expected and harmless.
  if (msg.includes('node: --require is not allowed in NODE_OPTIONS')) {
    return { level: 'debug', normalized: msg };
  }

  return { level: 'warn', normalized: msg };
}

export function recordGatewayStartupStderrLine(lines: string[], line: string): void {
  const normalized = line.trim();
  if (!normalized) return;
  lines.push(normalized);
  if (lines.length > MAX_STDERR_LINES) {
    lines.splice(0, lines.length - MAX_STDERR_LINES);
  }
}

/**
 * Gateway 启动阶段追踪收集器
 * 用于收集和汇总 Gateway 启动各阶段的耗时数据
 */
export class GatewayStartupTraceCollector {
  private stages: Array<{ name: string; durationMs: number }> = [];
  private totalMs = 0;
  private stageCount = 0;
  private lastStageName = '';
  private readonly maxTotalMs: number;

  constructor(options?: { maxTotalMs?: number }) {
    this.maxTotalMs = options?.maxTotalMs ?? 30_000;
  }

  /**
   * 记录一个启动阶段
   * 当 durationMs 大于 0 且累计总耗时不超过 maxTotalMs 时记录
   */
  recordStage(name: string, durationMs: number): void {
    if (durationMs > 0 && this.totalMs + durationMs <= this.maxTotalMs) {
      this.stages.push({ name, durationMs });
      this.totalMs += durationMs;
      this.stageCount += 1;
      this.lastStageName = name;
    }
  }

  /**
   * 获取启动追踪摘要
   */
  getSummary(): {
    stageCount: number;
    lastStage: string;
    totalMs: number;
    slowestStage: { name: string; durationMs: number } | null;
  } {
    let slowestStage: { name: string; durationMs: number } | null = null;
    for (const stage of this.stages) {
      if (!slowestStage || stage.durationMs > slowestStage.durationMs) {
        slowestStage = stage;
      }
    }
    return {
      stageCount: this.stageCount,
      lastStage: this.lastStageName,
      totalMs: this.totalMs,
      slowestStage,
    };
  }

  /**
   * 重置所有状态
   */
  reset(): void {
    this.stages = [];
    this.totalMs = 0;
    this.stageCount = 0;
    this.lastStageName = '';
  }
}
