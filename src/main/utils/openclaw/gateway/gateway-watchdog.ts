import net from 'net';
import WebSocket from 'ws';

type WatchdogConfig = {
  host: string;
  port: number;
  probeIntervalMs: number;
  probeTimeoutMs: number;
  maxConsecutiveFailures: number;
};

const DEFAULT_CONFIG: WatchdogConfig = {
  host: '127.0.0.1',
  port: 18789,
  probeIntervalMs: 60_000,
  probeTimeoutMs: 10_000,
  maxConsecutiveFailures: 3,
};

type ProbeResult = {
  portReachable: boolean;
  wsHandshakeOk: boolean;
  error?: string;
};

function probePort(host: string, port: number, timeoutMs: number): Promise<boolean> {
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

function probeWebSocket(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://${host}:${port}/ws`);
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { ws.terminate(); } catch { /* ignore */ }
        resolve(false);
      }
    }, timeoutMs);

    ws.on('open', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        try { ws.terminate(); } catch { /* ignore */ }
        resolve(true);
      }
    });

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString()) as { type?: string; event?: string };
        if (msg.type === 'event' && msg.event === 'connect.challenge') {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            try { ws.terminate(); } catch { /* ignore */ }
            resolve(true);
          }
        }
      } catch {
        // ignore parse errors
      }
    });

    ws.on('error', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(false);
      }
    });

    ws.on('close', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(false);
      }
    });
  });
}

async function runProbe(config: WatchdogConfig): Promise<ProbeResult> {
  const portReachable = await probePort(config.host, config.port, config.probeTimeoutMs);
  if (!portReachable) {
    return { portReachable: false, wsHandshakeOk: false, error: 'port unreachable' };
  }

  const wsHandshakeOk = await probeWebSocket(config.host, config.port, config.probeTimeoutMs);
  if (!wsHandshakeOk) {
    return { portReachable: true, wsHandshakeOk: false, error: 'ws handshake failed' };
  }

  return { portReachable: true, wsHandshakeOk: true };
}

function main(): void {
  const config: WatchdogConfig = {
    ...DEFAULT_CONFIG,
    ...(process.env.WATCHDOG_CONFIG ? JSON.parse(process.env.WATCHDOG_CONFIG) : {}),
  };

  let consecutiveFailures = 0;
  let lastHealthyAt = Date.now();

  let probeTimer: NodeJS.Timeout | null = null;

  const log = (level: 'info' | 'warn' | 'error', msg: string) => {
    const timestamp = new Date().toISOString();
    const prefix = `[gateway-watchdog ${timestamp}]`;
    if (level === 'info') process.stdout.write(`${prefix} ${msg}\n`);
    else if (level === 'warn') process.stderr.write(`${prefix} WARN: ${msg}\n`);
    else process.stderr.write(`${prefix} ERROR: ${msg}\n`);
  };

  const runSingleProbe = async (): Promise<void> => {
    try {
      const result = await runProbe(config);

      if (result.portReachable && result.wsHandshakeOk) {
        if (consecutiveFailures > 0) {
          log('info', `Gateway recovered after ${consecutiveFailures} failures`);
          if (process.send) {
            process.send({ type: 'watchdog:recovered', consecutiveFailures });
          }
        }
        consecutiveFailures = 0;
        lastHealthyAt = Date.now();
        return;
      }

      consecutiveFailures += 1;
      log('warn', `Probe failed: ${result.error} (${consecutiveFailures}/${config.maxConsecutiveFailures})`);

      if (consecutiveFailures >= config.maxConsecutiveFailures) {
        log('error', `Gateway unhealthy after ${consecutiveFailures} consecutive failures, requesting restart`);
        if (process.send) {
          process.send({
            type: 'watchdog:unhealthy',
            consecutiveFailures,
            lastHealthyAt,
            error: result.error,
            port: config.port,
          });
        }
      }
    } catch (err) {
      consecutiveFailures += 1;
      const errorMsg = err instanceof Error ? err.message : String(err);
      log('error', `Probe exception: ${errorMsg} (${consecutiveFailures}/${config.maxConsecutiveFailures})`);

      if (consecutiveFailures >= config.maxConsecutiveFailures && process.send) {
        process.send({
          type: 'watchdog:unhealthy',
          consecutiveFailures,
          lastHealthyAt,
          error: errorMsg,
          port: config.port,
        });
      }
    }
  };

  const startProbing = (): void => {
    if (probeTimer) clearInterval(probeTimer);
    void runSingleProbe();
    probeTimer = setInterval(() => void runSingleProbe(), config.probeIntervalMs);
  };

  const stopProbing = (): void => {
    if (probeTimer) {
      clearInterval(probeTimer);
      probeTimer = null;
    }
  };

  log('info', `Watchdog started (host=${config.host}, port=${config.port}, interval=${config.probeIntervalMs}ms, maxFailures=${config.maxConsecutiveFailures})`);

  startProbing();

  process.on('message', (msg: { type: string; port?: number }) => {
    if (msg.type === 'watchdog:update-port' && msg.port) {
      config.port = msg.port;
      consecutiveFailures = 0;
      lastHealthyAt = Date.now();
      log('info', `Watchdog port updated to ${config.port}`);
    }

    if (msg.type === 'watchdog:pause') {
      stopProbing();
      log('info', 'Watchdog paused');
    }

    if (msg.type === 'watchdog:resume') {
      consecutiveFailures = 0;
      lastHealthyAt = Date.now();
      startProbing();
      log('info', 'Watchdog resumed');
    }
  });

  process.on('disconnect', () => {
    stopProbing();
    log('info', 'Parent disconnected, watchdog exiting');
    process.exit(0);
  });
}

main();
