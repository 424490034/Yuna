// info Yuna Browser Relay 宿主：在 IDE worker 内启动 OMP relay 服务
// info 扩展由主进程单独安装到 Yuna 独立目录；此处传入占位 updater 目录，避免 OMP 自动改写 Yuna 扩展

import * as os from 'node:os';
import * as path from 'node:path';

import type { RelayServer } from '@oh-my-pi/pi-coding-agent/tools/browser/relay/server';

/** Yuna relay 默认端口（与扩展 options 默认值保持一致） */
const RELAY_PORT = 9224;

/** Yuna relay 端点 */
const RELAY_URL = `http://127.0.0.1:${RELAY_PORT}`;

/** relay 探活超时（毫秒） */
const PROBE_TIMEOUT_MS = 1500;

/** relay 连接等待窗口（毫秒） */
const CONNECT_WAIT_MS = 15000;

/** relay 连接轮询间隔（毫秒） */
const POLL_INTERVAL_MS = 150;

/** relay 确保结果 */
export interface BrowserRelayEnsureResult {
  /** 中继服务是否可用 */
  running: boolean;
  /** 扩展是否已连接 */
  connected: boolean;
}

/** 已启动的 relay 实例（worker 生命周期内复用） */
let relayServer: RelayServer | null = null;

/** relay 启动单飞 Promise */
let relayPromise: Promise<BrowserRelayEnsureResult> | null = null;

/** 探测 relay `/json/version` 状态码；不可达返回 null */
async function probeRelayStatus(timeoutMs = PROBE_TIMEOUT_MS): Promise<number | null> {
  try {
    const response = await fetch(`${RELAY_URL}/json/version`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response.status;
  } catch {
    return null;
  }
}

/** 判断 relay 是否已连接扩展（200 为已连接，503 为等待扩展） */
async function isRelayConnected(): Promise<boolean> {
  const connected = (await probeRelayStatus()) === 200;
  return connected;
}

/** 单次探测 relay 是否已连接扩展（不等待、不启动服务） */
export async function isYunaBrowserRelayConnected(): Promise<boolean> {
  return isRelayConnected();
}

/** 等待扩展连接（覆盖 MV3 重连/唤醒窗口；超时按未连接处理，fallback 到专用 profile） */
async function waitRelayConnected(): Promise<boolean> {
  const deadline = Date.now() + CONNECT_WAIT_MS;
  for (;;) {
    if (await isRelayConnected()) {
      return true;
    }
    if (Date.now() >= deadline) {
      return false;
    }
    await Bun.sleep(POLL_INTERVAL_MS);
  }
}

/** 启动或复用 Yuna relay */
async function startOrAdoptRelay(): Promise<BrowserRelayEnsureResult> {
  const existing = await probeRelayStatus();
  if (existing !== null) {
    return { running: true, connected: existing === 200 };
  }

  if (!relayServer) {
    try {
      const { startRelayServer } = await import(
        '@oh-my-pi/pi-coding-agent/tools/browser/relay/server'
      );
      relayServer = startRelayServer({
        port: RELAY_PORT,
        group: { title: 'Yuna', color: 'cyan' },
        // info 传入非扩展目录：OMP 自更新逻辑不会命中，避免覆盖 Yuna 品牌扩展
        extensionDir: path.join(os.tmpdir(), 'yuna-browser-relay-updater'),
      });
    } catch (error) {
      // info 端口竞争：另一个 relay 可能刚启动，探活成功则直接复用
      const raced = await probeRelayStatus();
      if (raced !== null) {
        return { running: true, connected: raced === 200 };
      }
      throw error;
    }
  }

  const running = (await probeRelayStatus()) !== null;
  if (!running) {
    relayServer = null;
  }
  const connected = running ? await waitRelayConnected() : false;
  return { running, connected };
}

/**
 * 确保 Yuna Browser Relay 可用。
 * 启动单飞；服务不可用时抛错，由调用方回退专用 profile。
 */
export function ensureYunaBrowserRelay(): Promise<BrowserRelayEnsureResult> {
  relayPromise ??= startOrAdoptRelay().catch((error: unknown) => {
    relayPromise = null;
    throw error;
  });
  return relayPromise;
}
