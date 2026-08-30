import { GATEWAY_COMPACTION_RECOVERY_GRACE_MS } from './recovery-budget';

const COMPACTION_DIAGNOSTIC_PATTERN = /\[compaction-diag\]\s+(start|end)\b/;

/** 跟踪 OpenClaw 自有进程上报的上下文压缩生命周期 */
export class GatewayCompactionActivity {
  private active = false;
  private expiryTimer: NodeJS.Timeout | null = null;

  constructor(private readonly onChange: (active: boolean) => void) {}

  isActive(): boolean {
    return this.active;
  }

  // 从 stderr 行解析压缩诊断标记
  recordStderrLine(line: string): void {
    const phase = COMPACTION_DIAGNOSTIC_PATTERN.exec(line)?.[1];
    if (phase === 'start') {
      this.setActive(true);
    } else if (phase === 'end') {
      this.setActive(false);
    }
  }

  reset(): void {
    this.setActive(false);
  }

  private setActive(active: boolean): void {
    if (this.expiryTimer) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
    if (this.active === active) {
      // 保持 active 时续期过期定时器，缺失 end 诊断也不会永久抑制恢复
      if (active) this.scheduleExpiry();
      return;
    }

    this.active = active;
    if (active) this.scheduleExpiry();
    this.onChange(active);
  }

  private scheduleExpiry(): void {
    this.expiryTimer = setTimeout(() => {
      this.expiryTimer = null;
      this.setActive(false);
    }, GATEWAY_COMPACTION_RECOVERY_GRACE_MS);
  }
}
