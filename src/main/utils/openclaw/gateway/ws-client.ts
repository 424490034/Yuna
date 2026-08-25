import WebSocket from 'ws';
import type { DeviceIdentity } from '../utils/device-identity';
import type { PendingGatewayRequest } from './request-store';
import {
  buildDeviceAuthPayloadV3,
  publicKeyRawBase64UrlFromPem,
  signDevicePayload,
} from '../utils/device-identity';
import { logger } from '../utils/logger';
import { getGatewayStartRetryAfterMs } from './startup-recovery';
import {
  isGatewayWsTraceEnabled,
  redactGatewayFrameForTrace,
  summarizeGatewayFrameForTrace,
} from './ws-trace';

/** Gateway challenge 等待超时时间 */
export const GATEWAY_CHALLENGE_TIMEOUT_MS = 15_000;
/**
 * Gateway connect 握手响应等待超时时间
 * Gateway 服务端自身有 60s 握手超时，会在 60s 时主动关闭连接
 * 客户端超时设为 65s，略大于服务端超时，确保由服务端关闭触发重试
 * 避免客户端和服务端同时关闭造成竞态
 */
export const GATEWAY_CONNECT_HANDSHAKE_TIMEOUT_MS = 65_000;

/** 探测 Gateway 是否准备好并复用连接进行握手 */
export async function probeAndConnectGateway(options: {
  port: number;
  deviceIdentity: DeviceIdentity | null;
  platform: string;
  deviceFamily?: string;
  pendingRequests: Map<string, PendingGatewayRequest>;
  getToken: () => Promise<string>;
  onHandshakeComplete: (ws: WebSocket) => void;
  onMessage: (message: unknown) => void;
  onCloseAfterHandshake: (code: number) => void;
  probeTimeoutMs?: number;
  challengeTimeoutMs?: number;
  connectTimeoutMs?: number;
  skipProbe?: boolean;
}): Promise<WebSocket> {
  const probeTimeoutMs = options.probeTimeoutMs ?? 1500;
  const challengeTimeoutMs =
    options.challengeTimeoutMs ?? GATEWAY_CHALLENGE_TIMEOUT_MS;
  const connectTimeoutMs =
    options.connectTimeoutMs ?? GATEWAY_CONNECT_HANDSHAKE_TIMEOUT_MS;
  const skipProbe = options.skipProbe ?? false;

  return await new Promise<WebSocket>((resolve, reject) => {
    const wsUrl = `ws://localhost:${options.port}/ws`;
    const ws = new WebSocket(wsUrl);
    let handshakeComplete = false;
    let connectId: string | null = null;
    let handshakeTimeout: NodeJS.Timeout | null = null;
    let challengeTimer: NodeJS.Timeout | null = null;
    let probeTimer: NodeJS.Timeout | null = null;
    let challengeReceived = false;
    let settled = false;

    /** 清理所有定时器和请求 */
    const cleanup = () => {
      if (probeTimer) {
        clearTimeout(probeTimer);
        probeTimer = null;
      }
      if (challengeTimer) {
        clearTimeout(challengeTimer);
        challengeTimer = null;
      }
      if (handshakeTimeout) {
        clearTimeout(handshakeTimeout);
        handshakeTimeout = null;
      }
      if (connectId && options.pendingRequests.has(connectId)) {
        const request = options.pendingRequests.get(connectId);
        if (request) {
          clearTimeout(request.timeout);
        }
        options.pendingRequests.delete(connectId);
      }
    };

    const resolveOnce = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ws);
    };

    const rejectOnce = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        // info 使用 terminate()（TCP RST）替代 close()（WS 关闭握手）
        // 失败的连接尝试是短生命周期的，不需要优雅关闭
        // close() 在 Windows 上会留下 TIME_WAIT 连接，大量重试会累积导致端口耗尽
        ws.terminate();
      } catch {
        // ignore
      }
      reject(error instanceof Error ? error : new Error(String(error)));
    };

    /** 发送 connect 握手帧 */
    const sendConnectHandshake = async (challengeNonce: string) => {
      logger.debug('Sending connect handshake with challenge nonce');

      const currentToken = await options.getToken();
      const connectPayload = buildGatewayConnectFrame({
        challengeNonce,
        token: currentToken,
        deviceIdentity: options.deviceIdentity,
        platform: options.platform,
        deviceFamily: options.deviceFamily,
      });
      connectId = connectPayload.connectId;

      if (isGatewayWsTraceEnabled()) {
        logger.debug('[gateway-ws-trace] send', {
          summary: summarizeGatewayFrameForTrace(connectPayload.frame),
          frame: redactGatewayFrameForTrace(connectPayload.frame),
        });
      }

      const frameJson = JSON.stringify(connectPayload.frame);
      logger.debug(`Connect frame: ${frameJson}`);
      ws.send(frameJson, (error) => {
        if (error) {
          logger.error(`Failed to send connect frame: ${error.message}`);
          rejectOnce(
            new Error(`Failed to send connect frame: ${error.message}`),
          );
        } else {
          logger.debug('Connect frame sent successfully');
        }
      });

      const requestTimeout = setTimeout(() => {
        if (!handshakeComplete) {
          logger.error('Gateway connect handshake timed out');
          rejectOnce(new Error('Connect handshake timeout'));
        }
      }, connectTimeoutMs);
      handshakeTimeout = requestTimeout;

      options.pendingRequests.set(connectId, {
        resolve: () => {
          handshakeComplete = true;
          logger.debug('Gateway connect handshake completed');
          options.onHandshakeComplete(ws);
          resolveOnce();
        },
        reject: (error) => {
          const retryAfterMs = getGatewayStartRetryAfterMs(error);
          const errorMessage =
            error instanceof Error ? error.message : String(error);
          if (errorMessage.includes('gateway starting; retry shortly')) {
            logger.warn(
              `Gateway 正在启动，${retryAfterMs ?? 1000}ms 后重试连接`,
            );
          } else {
            logger.error('Gateway connect handshake failed:', error);
          }
          rejectOnce(error);
        },
        timeout: requestTimeout,
        method: 'connect',
        startedAt: Date.now(),
      });
    };

    /** 探测定时器 - 如果在超时时间内没有收到 challenge，则认为 Gateway 未准备好 */
    if (!skipProbe) {
      probeTimer = setTimeout(() => {
        if (!challengeReceived && !settled) {
          logger.debug('Gateway probe timeout, not ready yet');
          rejectOnce(new Error('Gateway probe timeout'));
        }
      }, probeTimeoutMs);
    }

    /** challenge 定时器 - 如果在超时时间内没有收到 challenge，则认为握手失败 */
    challengeTimer = setTimeout(() => {
      if (!challengeReceived && !settled) {
        logger.error('Gateway connect.challenge not received within timeout');
        rejectOnce(
          new Error('Timed out waiting for connect.challenge from Gateway'),
        );
      }
    }, challengeTimeoutMs);

    ws.on('open', () => {
      logger.debug(
        'Gateway WebSocket opened, waiting for connect.challenge...',
      );
    });

    ws.on('message', (data) => {
      try {
        const message = JSON.parse(data.toString());
        if (isGatewayWsTraceEnabled()) {
          logger.debug('[gateway-ws-trace] recv', {
            summary: summarizeGatewayFrameForTrace(message),
            frame: redactGatewayFrameForTrace(message),
          });
        }
        if (
          !challengeReceived &&
          typeof message === 'object' &&
          message !== null &&
          message.type === 'event' &&
          message.event === 'connect.challenge'
        ) {
          challengeReceived = true;
          // 清除探测和 challenge 定时器
          if (probeTimer) {
            clearTimeout(probeTimer);
            probeTimer = null;
          }
          if (challengeTimer) {
            clearTimeout(challengeTimer);
            challengeTimer = null;
          }
          const nonce = message.payload?.nonce as string | undefined;
          if (!nonce) {
            rejectOnce(new Error('Gateway connect.challenge missing nonce'));
            return;
          }
          logger.debug('Received connect.challenge, sending handshake');
          void sendConnectHandshake(nonce);
          return;
        }

        options.onMessage(message);
      } catch (error) {
        logger.debug('Failed to parse Gateway WebSocket message:', error);
      }
    });

    ws.on('close', (code, reason) => {
      const reasonStr = reason?.toString() || 'unknown';
      if (!settled) {
        logger.warn(
          `Gateway WebSocket closed before handshake (code=${code}, reason=${reasonStr})`,
        );
        rejectOnce(
          new Error(`WebSocket closed before handshake: ${reasonStr}`),
        );
        return;
      }
      if (handshakeComplete) {
        logger.debug(
          `Gateway WebSocket closed after handshake (code=${code}, reason=${reasonStr})`,
        );
        options.onCloseAfterHandshake(code);
      }
    });

    ws.on('error', (error) => {
      logger.error(`Gateway WebSocket error: ${error.message}`);
      if (!settled) {
        rejectOnce(new Error(`WebSocket error: ${error.message}`));
      }
    });
  });
}

/** 构建 Gateway connect 帧 */
export function buildGatewayConnectFrame(options: {
  challengeNonce: string;
  token: string;
  deviceIdentity: DeviceIdentity | null;
  platform: string;
  deviceFamily?: string;
}): { connectId: string; frame: Record<string, unknown> } {
  const connectId = `connect-${Date.now()}`;
  const role = 'operator';
  const scopes = ['operator.admin'];
  const signedAtMs = Date.now();
  const clientId = 'gateway-client';
  const clientMode = 'ui';

  const device = (() => {
    if (!options.deviceIdentity) return undefined;

    const payload = buildDeviceAuthPayloadV3({
      deviceId: options.deviceIdentity.deviceId,
      clientId,
      clientMode,
      role,
      scopes,
      signedAtMs,
      token: options.token ?? null,
      nonce: options.challengeNonce,
      platform: options.platform,
      deviceFamily: options.deviceFamily ?? null,
    });
    logger.debug(`Device auth payload for signing: ${payload}`);
    const signature = signDevicePayload(
      options.deviceIdentity.privateKeyPem,
      payload,
    );
    return {
      id: options.deviceIdentity.deviceId,
      publicKey: publicKeyRawBase64UrlFromPem(
        options.deviceIdentity.publicKeyPem,
      ),
      signature,
      signedAt: signedAtMs,
      nonce: options.challengeNonce,
    };
  })();

  return {
    connectId,
    frame: {
      type: 'req',
      id: connectId,
      method: 'connect',
      params: {
        minProtocol: 4,
        maxProtocol: 4,
        client: {
          id: clientId,
          displayName: 'YuanX',
          version: '0.1.0',
          platform: options.platform,
          mode: clientMode,
          deviceFamily: options.deviceFamily,
        },
        auth: {
          token: options.token,
        },
        // info 声明 tool-events 能力：Gateway 按能力协商推送 tool.started/updated/completed
        // 生命周期事件，缺失声明会导致渲染层工具调用过程不可见
        caps: ['tool-events'],
        role,
        scopes,
        device,
      },
    },
  };
}

/**
 * 等待 Gateway 准备好（仅探测，不连接）
 * 默认重试 2400 次 × 200ms = 480s 预算
 * OpenClaw 2026.6.5+ 因插件契约校验和模型预热，启动耗时可达 ~100s，
 * 旧默认 300 次（~60s）会误判超时
 */
export async function waitForGatewayReady(options: {
  port: number;
  getProcessExitCode: () => number | null;
  retries?: number;
  intervalMs?: number;
}): Promise<void> {
  const retries = options.retries ?? 2400;
  const intervalMs = options.intervalMs ?? 200;

  for (let i = 0; i < retries; i++) {
    const exitCode = options.getProcessExitCode();
    if (exitCode !== null) {
      logger.error(`Gateway process exited before ready (code=${exitCode})`);
      throw new Error(
        `Gateway process exited before becoming ready (code=${exitCode})`,
      );
    }

    try {
      const ready = await probeGatewayReady(options.port, 1500);
      if (ready) {
        logger.debug(`Gateway ready after ${i + 1} attempt(s)`);
        return;
      }
    } catch {
      // Gateway not ready yet.
    }

    if (i > 0 && i % 10 === 0) {
      logger.debug(
        `Still waiting for Gateway... (attempt ${i + 1}/${retries})`,
      );
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  logger.error(
    `Gateway failed to become ready after ${retries} attempts on port ${options.port}`,
  );
  throw new Error(
    `Gateway failed to start after ${retries} retries (port ${options.port})`,
  );
}

/** 探测 Gateway 是否准备好（仅探测，不连接） */
async function probeGatewayReady(
  port: number,
  timeoutMs = 1500,
): Promise<boolean> {
  return await new Promise<boolean>((resolve) => {
    const testWs = new WebSocket(`ws://localhost:${port}/ws`);
    let settled = false;

    const resolveOnce = (value: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try {
        // info 使用 terminate()（TCP RST）替代 close()（WS 关闭握手）
        // 避免 Windows 上留下 TIME_WAIT 连接，探测 WebSocket 是短生命周期的，不需要优雅关闭
        testWs.terminate();
      } catch {
        // ignore
      }
      resolve(value);
    };

    const timeout = setTimeout(() => {
      resolveOnce(false);
    }, timeoutMs);

    testWs.on('open', () => {
      // 不在 socket open 时 resolve，等待 challenge 消息
    });

    testWs.on('message', (data) => {
      try {
        const message = JSON.parse(data.toString()) as {
          type?: string;
          event?: string;
        };
        if (message.type === 'event' && message.event === 'connect.challenge') {
          resolveOnce(true);
        }
      } catch {
        // ignore malformed probe payloads
      }
    });

    testWs.on('error', () => {
      resolveOnce(false);
    });

    testWs.on('close', () => {
      resolveOnce(false);
    });
  });
}

/** 连接 Gateway（使用探测+握手一体化方式，支持重试） */
export async function connectGatewaySocket(options: {
  port: number;
  deviceIdentity: DeviceIdentity | null;
  platform: string;
  deviceFamily?: string;
  pendingRequests: Map<string, PendingGatewayRequest>;
  getToken: () => Promise<string>;
  onHandshakeComplete: (ws: WebSocket) => void;
  onMessage: (message: unknown) => void;
  onCloseAfterHandshake: (code: number) => void;
  probeTimeoutMs?: number;
  challengeTimeoutMs?: number;
  connectTimeoutMs?: number;
  skipProbe?: boolean;
  maxRetries?: number;
  retryIntervalMs?: number;
  totalTimeoutMs?: number;
  /** 获取 Gateway 进程退出码，用于在重试时检测进程是否已退出 */
  getProcessExitCode?: () => number | null;
  /** info 每次内层重试前调用，返回 true 表示生命周期已被取代（如 stop()），应中止连接 */
  shouldAbortRetry?: () => boolean;
}): Promise<WebSocket> {
  const maxRetries = options.maxRetries ?? 1000;
  // info 增加重试间隔到 1000ms，避免连接风暴淹没 Gateway
  const retryIntervalMs = options.retryIntervalMs ?? 1000;
  const probeTimeoutMs = options.probeTimeoutMs ?? 1500;
  const totalTimeoutMs = options.totalTimeoutMs ?? 120_000;
  const deadline = Date.now() + totalTimeoutMs;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    if (Date.now() > deadline) {
      throw new Error(
        `Gateway connection timed out after ${totalTimeoutMs}ms (${attempt - 1} attempts)`,
      );
    }

    // info 内层重试也校验生命周期：stop() 后 stale 连接流程须立即中止，不能等满 120s 预算
    if (options.shouldAbortRetry?.()) {
      throw new Error('Gateway connection aborted: lifecycle superseded');
    }

    /** 检查 Gateway 进程是否已退出，避免无效重试 */
    if (options.getProcessExitCode) {
      const exitCode = options.getProcessExitCode();
      if (exitCode !== null) {
        throw new Error(
          `Gateway process exited before connection (code=${exitCode})`,
        );
      }
    }

    try {
      logger.debug(
        `Connecting Gateway WebSocket (ws://localhost:${options.port}/ws, attempt ${attempt}/${maxRetries})`,
      );
      const ws = await probeAndConnectGateway({
        ...options,
        probeTimeoutMs,
      });
      logger.debug(`Gateway connected after ${attempt} attempt(s)`);
      return ws;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      /** 进程已退出则不再重试，直接抛出 */
      if (options.getProcessExitCode) {
        const exitCode = options.getProcessExitCode();
        if (exitCode !== null) {
          throw new Error(
            `Gateway process exited during connection attempt (code=${exitCode})`,
          );
        }
      }

      // 所有连接相关错误都重试（Gateway 可能还没准备好）
      const shouldRetry =
        errorMessage.includes('probe timeout') ||
        errorMessage.includes('ECONNREFUSED') ||
        errorMessage.includes('WebSocket closed before handshake') ||
        errorMessage.includes('WebSocket error') ||
        errorMessage.includes('Timed out waiting for connect.challenge') ||
        errorMessage.includes('Connect handshake timeout') ||
        errorMessage.includes('gateway starting; retry shortly');

      if (shouldRetry && attempt < maxRetries) {
        if (attempt % 10 === 0) {
          logger.debug(
            `Still waiting for Gateway... (attempt ${attempt}/${maxRetries})`,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, retryIntervalMs));
        continue;
      }
      // 其他错误或达到最大重试次数，直接抛出
      throw error;
    }
  }

  throw new Error(`Failed to connect Gateway after ${maxRetries} attempts`);
}
