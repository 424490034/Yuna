import net from 'net';
import { logger } from '../utils/logger';

type HealthResult = { ok: boolean; error?: string };
type HeartbeatAliveReason = 'pong' | 'message' | 'rpc' | 'port';

// info RPC 探针结果：skipped 表示 WS 断连等非故障场景，不计失败
type RpcProbeResult = { ok: boolean; skipped?: boolean; error?: string };

type PingOptions = {
  sendPing: () => void;
  onHeartbeatTimeout: (context: { consecutiveMisses: number; timeoutMs: number }) => void;
  intervalMs?: number;
  timeoutMs?: number;
  maxConsecutiveMisses?: number;
};

export type PortProbeOptions = {
  host: string;
  port: number;
  intervalMs?: number;
  timeoutMs?: number;
  maxConsecutiveFailures?: number;
  onPortFailure: (context: { consecutiveFailures: number; port: number }) => void;
  onPortRecovered: () => void;
};

export type RpcProbeOptions = {
  sendRpc: () => Promise<RpcProbeResult>;
  intervalMs?: number;
  timeoutMs?: number;
  maxConsecutiveFailures?: number;
  onRpcFailure: (context: { consecutiveFailures: number; error?: string }) => void;
  onRpcRecovered: () => void;
};

export class GatewayConnectionMonitor {
  private pingInterval: NodeJS.Timeout | null = null;
  private healthCheckInterval: NodeJS.Timeout | null = null;
  private portProbeInterval: NodeJS.Timeout | null = null;
  private rpcProbeInterval: NodeJS.Timeout | null = null;
  private lastPingAt = 0;
  private waitingForAlive = false;
  private consecutiveMisses = 0;
  private timeoutTriggered = false;
  private consecutivePortFailures = 0;
  private consecutiveRpcFailures = 0;
  private portProbeRunning = false;
  private rpcProbeRunning = false;
  // info 每个探针上次触发时间，用于检测系统睡眠/挂钟导致的定时器跳变
  private lastPingTickAt = 0;
  private lastPortProbeTickAt = 0;
  private lastRpcProbeTickAt = 0;

  // info 检测定时器跳变（间隔远大于周期说明发生睡眠/系统挂起），跳变时重置失败计数
  // info 返回 true 表示本次跳变已处理，调用方应跳过本轮探测
  private detectTimerJump(lastTickAt: number, intervalMs: number, label: string): boolean {
    const now = Date.now();
    if (lastTickAt > 0 && now - lastTickAt > intervalMs * 3) {
      logger.info(
        `Gateway ${label} detected timer jump (gap=${now - lastTickAt}ms > 3x interval=${intervalMs}ms), ` +
          'likely system sleep/resume, resetting failure counters and skipping this round',
      );
      this.resetAllFailureCounters();
      return true;
    }
    return false;
  }

  // info 重置全部失败计数（任一存活信号互通：进程活着时不应有多路累计失败）
  private resetAllFailureCounters(): void {
    this.consecutiveMisses = 0;
    this.consecutivePortFailures = 0;
    this.consecutiveRpcFailures = 0;
    this.timeoutTriggered = false;
    this.waitingForAlive = false;
  }

  startPing(options: PingOptions): void {
    const intervalMs = options.intervalMs ?? 30000;
    const timeoutMs = options.timeoutMs ?? 10000;
    const maxConsecutiveMisses = Math.max(1, options.maxConsecutiveMisses ?? 3);
    this.resetHeartbeatState();

    if (this.pingInterval) {
      clearInterval(this.pingInterval);
    }

    this.pingInterval = setInterval(() => {
      const now = Date.now();

      // info 睡眠/挂钟跳变检测：跳过本轮并重置计数，避免唤醒后立即误判 miss
      if (this.detectTimerJump(this.lastPingTickAt, intervalMs, 'heartbeat')) {
        this.lastPingTickAt = now;
        return;
      }
      this.lastPingTickAt = now;

      if (this.waitingForAlive && now - this.lastPingAt >= timeoutMs) {
        this.waitingForAlive = false;
        this.consecutiveMisses += 1;
        logger.warn(
          `Gateway heartbeat missed (${this.consecutiveMisses}/${maxConsecutiveMisses}, timeout=${timeoutMs}ms)`,
        );
        if (this.consecutiveMisses >= maxConsecutiveMisses && !this.timeoutTriggered) {
          this.timeoutTriggered = true;
          options.onHeartbeatTimeout({
            consecutiveMisses: this.consecutiveMisses,
            timeoutMs,
          });
          return;
        }
      }

      options.sendPing();
      this.waitingForAlive = true;
      this.lastPingAt = now;
    }, intervalMs);
  }

  markAlive(reason: HeartbeatAliveReason): void {
    if (this.consecutiveMisses > 0) {
      logger.debug(`Gateway heartbeat recovered via ${reason} (misses=${this.consecutiveMisses})`);
    }
    this.waitingForAlive = false;
    this.consecutiveMisses = 0;
    this.timeoutTriggered = false;
    // info 三路探针监测同一进程，任一路存活即互通重置其余失败计数，避免单路抖动累计误判
    this.consecutivePortFailures = 0;
    this.consecutiveRpcFailures = 0;
  }

  handlePong(): void {
    this.markAlive('pong');
  }

  getConsecutiveMisses(): number {
    return this.consecutiveMisses;
  }

  startHealthCheck(options: {
    shouldCheck: () => boolean;
    checkHealth: () => Promise<HealthResult>;
    onUnhealthy: (errorMessage: string) => void;
    onError: (error: unknown) => void;
    intervalMs?: number;
  }): void {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
    }

    this.healthCheckInterval = setInterval(async () => {
      if (!options.shouldCheck()) {
        return;
      }

      try {
        const health = await options.checkHealth();
        if (!health.ok) {
          const errorMessage = health.error ?? 'Health check failed';
          logger.warn(`Gateway health check failed: ${errorMessage}`);
          options.onUnhealthy(errorMessage);
        }
      } catch (error) {
        logger.error('Gateway health check error:', error);
        options.onError(error);
      }
    }, options.intervalMs ?? 30000);
  }

  startPortProbe(options: PortProbeOptions): void {
    const intervalMs = options.intervalMs ?? 30_000;
    const timeoutMs = options.timeoutMs ?? 5_000;
    const maxConsecutiveFailures = Math.max(1, options.maxConsecutiveFailures ?? 3);

    if (this.portProbeInterval) {
      clearInterval(this.portProbeInterval);
    }

    this.consecutivePortFailures = 0;

    this.portProbeInterval = setInterval(() => {
      // info 睡眠/挂钟跳变检测：唤醒后 Gateway 需要恢复时间，跳过本轮并重置计数
      if (this.detectTimerJump(this.lastPortProbeTickAt, intervalMs, 'port probe')) {
        this.lastPortProbeTickAt = Date.now();
        return;
      }
      this.lastPortProbeTickAt = Date.now();

      if (this.portProbeRunning) return;
      this.portProbeRunning = true;

      this.probePort(options.host, options.port, timeoutMs)
        .then((reachable) => {
          if (reachable) {
            if (this.consecutivePortFailures > 0) {
              logger.info(`Gateway port probe recovered after ${this.consecutivePortFailures} failures`);
              options.onPortRecovered();
            }
            this.consecutivePortFailures = 0;
          } else {
            this.consecutivePortFailures += 1;
            // info 显示值钳制在 max，防越界（与 RPC 探针相同）
            const shown = Math.min(this.consecutivePortFailures, maxConsecutiveFailures);
            logger.warn(
              `Gateway port probe failed: ${options.host}:${options.port} unreachable ` +
              `(${shown}/${maxConsecutiveFailures})`,
            );
            if (this.consecutivePortFailures >= maxConsecutiveFailures) {
              options.onPortFailure({
                consecutiveFailures: this.consecutivePortFailures,
                port: options.port,
              });
            }
          }
        })
        .catch(() => {
          this.consecutivePortFailures += 1;
          if (this.consecutivePortFailures >= maxConsecutiveFailures) {
            options.onPortFailure({
              consecutiveFailures: this.consecutivePortFailures,
              port: options.port,
            });
          }
        })
        .finally(() => {
          this.portProbeRunning = false;
        });
    }, intervalMs);
  }

  startRpcProbe(options: RpcProbeOptions): void {
    const intervalMs = options.intervalMs ?? 45_000;
    const maxConsecutiveFailures = Math.max(1, options.maxConsecutiveFailures ?? 3);

    if (this.rpcProbeInterval) {
      clearInterval(this.rpcProbeInterval);
    }

    this.consecutiveRpcFailures = 0;

    this.rpcProbeInterval = setInterval(async () => {
      // info 睡眠/挂钟跳变检测：唤醒后跳过本轮并重置计数
      if (this.detectTimerJump(this.lastRpcProbeTickAt, intervalMs, 'rpc probe')) {
        this.lastRpcProbeTickAt = Date.now();
        return;
      }
      this.lastRpcProbeTickAt = Date.now();

      if (this.rpcProbeRunning) return;
      this.rpcProbeRunning = true;

      try {
        const result = await options.sendRpc();
        // info WS 断连等场景标记 skipped，不计失败（断连由专门的重连机制负责）
        if (result.skipped) {
          logger.debug('Gateway RPC probe skipped (transport not ready)');
          return;
        }
        if (result.ok) {
          if (this.consecutiveRpcFailures > 0) {
            logger.info(`Gateway RPC probe recovered after ${this.consecutiveRpcFailures} failures`);
            options.onRpcRecovered();
          }
          this.consecutiveRpcFailures = 0;
          this.markAlive('rpc');
        } else {
          this.consecutiveRpcFailures += 1;
          // info 达到阈值后显示值钳制在 max（计数器仅作诊断展示，重启由 deadline 控制器决策）：
          // 越界累加会造成 (4/3) 之类的显示矛盾
          const shown = Math.min(this.consecutiveRpcFailures, maxConsecutiveFailures);
          logger.warn(
            `Gateway RPC probe failed (${shown}/${maxConsecutiveFailures}): ${result.error ?? 'unknown'}`,
          );
          if (this.consecutiveRpcFailures >= maxConsecutiveFailures) {
            options.onRpcFailure({
              consecutiveFailures: this.consecutiveRpcFailures,
              error: result.error,
            });
          }
        }
      } catch (err) {
        this.consecutiveRpcFailures += 1;
        const errorMsg = err instanceof Error ? err.message : String(err);
        // info 同上：显示值钳制在 max，防越界
        const shown = Math.min(this.consecutiveRpcFailures, maxConsecutiveFailures);
        logger.warn(
          `Gateway RPC probe exception (${shown}/${maxConsecutiveFailures}): ${errorMsg}`,
        );
        if (this.consecutiveRpcFailures >= maxConsecutiveFailures) {
          options.onRpcFailure({
            consecutiveFailures: this.consecutiveRpcFailures,
            error: errorMsg,
          });
        }
      } finally {
        this.rpcProbeRunning = false;
      }
    }, intervalMs);
  }

  private probePort(host: string, port: number, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = new net.Socket();
      const timer = setTimeout(() => {
        socket.destroy();
        resolve(false);
      }, timeoutMs);

      socket.connect(port, host, () => {
        clearTimeout(timer);
        socket.destroy();
        resolve(true);
      });

      socket.on('error', () => {
        clearTimeout(timer);
        socket.destroy();
        resolve(false);
      });
    });
  }

  clear(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
      this.healthCheckInterval = null;
    }
    if (this.portProbeInterval) {
      clearInterval(this.portProbeInterval);
      this.portProbeInterval = null;
    }
    if (this.rpcProbeInterval) {
      clearInterval(this.rpcProbeInterval);
      this.rpcProbeInterval = null;
    }
    this.resetHeartbeatState();
    this.consecutivePortFailures = 0;
    this.consecutiveRpcFailures = 0;
    this.lastPingTickAt = 0;
    this.lastPortProbeTickAt = 0;
    this.lastRpcProbeTickAt = 0;
  }

  private resetHeartbeatState(): void {
    this.lastPingAt = 0;
    this.waitingForAlive = false;
    this.consecutiveMisses = 0;
    this.timeoutTriggered = false;
  }
}
