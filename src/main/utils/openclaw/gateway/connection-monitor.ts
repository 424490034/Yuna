import net from 'net';
import { logger } from '../utils/logger';

type HealthResult = { ok: boolean; error?: string };
type HeartbeatAliveReason = 'pong' | 'message' | 'rpc' | 'port';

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
  sendRpc: () => Promise<{ ok: boolean; error?: string }>;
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
            logger.warn(
              `Gateway port probe failed: ${options.host}:${options.port} unreachable ` +
              `(${this.consecutivePortFailures}/${maxConsecutiveFailures})`,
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
      if (this.rpcProbeRunning) return;
      this.rpcProbeRunning = true;

      try {
        const result = await options.sendRpc();
        if (result.ok) {
          if (this.consecutiveRpcFailures > 0) {
            logger.info(`Gateway RPC probe recovered after ${this.consecutiveRpcFailures} failures`);
            options.onRpcRecovered();
          }
          this.consecutiveRpcFailures = 0;
          this.markAlive('rpc');
        } else {
          this.consecutiveRpcFailures += 1;
          logger.warn(
            `Gateway RPC probe failed (${this.consecutiveRpcFailures}/${maxConsecutiveFailures}): ${result.error ?? 'unknown'}`,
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
        logger.warn(
          `Gateway RPC probe exception (${this.consecutiveRpcFailures}/${maxConsecutiveFailures}): ${errorMsg}`,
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
  }

  private resetHeartbeatState(): void {
    this.lastPingAt = 0;
    this.waitingForAlive = false;
    this.consecutiveMisses = 0;
    this.timeoutTriggered = false;
  }
}
