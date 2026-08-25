export type GatewayStderrClassification = {
  level: 'drop' | 'debug' | 'info' | 'warn';
  normalized: string;
};

const MAX_STDERR_LINES = 120;
// info ANSI 颜色码清洗，避免带色日志无法匹配降噪规则
const ANSI_ESCAPE_PATTERN = new RegExp(String.raw`\u001B\[[0-?]*[ -/]*[@-~]`, 'g');

export function classifyGatewayStderrMessage(message: string): GatewayStderrClassification {
  const msg = message.trim();
  if (!msg) {
    return { level: 'drop', normalized: msg };
  }
  // info 清洗 ANSI 转义后再匹配，原始内容原样透出
  const plain = msg.replace(ANSI_ESCAPE_PATTERN, '');

  // startup trace 行：启动阶段耗时诊断，降为 info 级别
  if (plain.includes('startup trace:')) {
    return { level: 'info', normalized: msg };
  }

  // Known noisy lines that are not actionable for Gateway lifecycle debugging.
  if (plain.includes('openclaw-control-ui') && plain.includes('token_mismatch')) {
    return { level: 'drop', normalized: msg };
  }
  if (plain.includes('closed before connect') && plain.includes('token mismatch')) {
    return { level: 'drop', normalized: msg };
  }
  if (plain.includes('[ws] closed before connect') && plain.includes('code=1005')) {
    return { level: 'debug', normalized: msg };
  }
  // info 仅 ws_upgrade_started 阶段且 ua=n/a 的 1006 属启动期客户端探测断开，可降噪；
  // 其他 1006 可能是真实异常，保持 warn
  if (
    plain.includes('[ws] closed before connect')
    && plain.includes('code=1006')
    && plain.includes('phase=ws_upgrade_started')
    && plain.includes('ua=n/a')
  ) {
    return { level: 'debug', normalized: msg };
  }
  if (plain.includes('security warning: dangerous config flags enabled')) {
    return { level: 'debug', normalized: msg };
  }

  // Downgrade frequent non-fatal noise.
  if (plain.includes('ExperimentalWarning')) return { level: 'debug', normalized: msg };
  if (plain.includes('DeprecationWarning')) return { level: 'debug', normalized: msg };
  // info 旧前缀环境变量改名提示（DeprecationWarning 附带说明行）
  if (plain.includes('Rename them by replacing the legacy prefix with OPENCLAW_')) {
    return { level: 'debug', normalized: msg };
  }
  // info --trace-deprecation 使用提示行
  if (plain.includes('--trace-deprecation') && plain.includes('show where the warning was created')) {
    return { level: 'debug', normalized: msg };
  }
  if (plain.includes('Debugger attached')) return { level: 'debug', normalized: msg };

  // info 旧插件残留配置告警为提示性信息
  if (plain.includes('Config warnings:')) return { level: 'debug', normalized: msg };

  // Electron restricts NODE_OPTIONS in packaged apps; this is expected and harmless.
  if (plain.includes('node: --require is not allowed in NODE_OPTIONS')) {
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
