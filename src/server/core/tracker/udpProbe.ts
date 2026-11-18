import dgram from 'node:dgram';
import { randomInt } from 'node:crypto';
import { HttpError } from '../errors';
import type { TrackerProbeResult } from './types';
import { parseProbeUrl, unwrapHostname } from './urlPolicy';

/** 默认 UDP 超时毫秒 */
const DEFAULT_TIMEOUT_MS = 3000;
/** BEP 15 连接协议标识 */
const PROTOCOL_ID = 0x41727101980n;
/** 连接动作码 */
const ACTION_CONNECT = 0;

/** UDP 探测选项 */
export interface UdpProbeOptions {
  /** 超时毫秒 */
  timeoutMs?: number;
}

/**
 * 构建 BEP 15 连接请求
 * @param transactionId 事务 ID
 * @returns 请求字节
 */
const buildConnectRequest = (transactionId: number): Buffer => {
  const buffer = Buffer.alloc(16);
  buffer.writeBigUInt64BE(PROTOCOL_ID, 0);
  buffer.writeUInt32BE(ACTION_CONNECT, 8);
  buffer.writeUInt32BE(transactionId, 12);
  return buffer;
};

/**
 * 探测 UDP Tracker 的 BEP 15 connect 响应
 * @param rawUrl Tracker 地址
 * @param options 探测选项
 * @returns 探测结果
 */
export const probeUdpTracker = (
  rawUrl: string,
  options: UdpProbeOptions = {},
): Promise<TrackerProbeResult> => {
  const parsed = parseProbeUrl(rawUrl);
  if (parsed.protocol !== 'udp:') {
    throw new HttpError(400, 'INVALID_TRACKER_URL', 'UDP 探测仅支持 udp 协议');
  }
  const transport = 'udp' as const;
  const startedAt = Date.now();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise<TrackerProbeResult>((resolve) => {
    const host = unwrapHostname(parsed.hostname);
    const port = Number(parsed.port);
    const transactionId = randomInt(0, 0x100000000);
    let settled = false;
    let socket: dgram.Socket | null = null;
    let timer: NodeJS.Timeout | null = null;

    /**
     * 结束探测并释放套接字
     * @param result 探测结果
     */
    const settle = (result: TrackerProbeResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      if (socket) {
        try {
          socket.close();
        } catch {
          /* 套接字已关闭 */
        }
      }
      resolve(result);
    };

    /**
     * 构建失败结果
     * @param message 错误信息
     * @returns 结果
     */
    const failure = (message: string): TrackerProbeResult => {
      const probedAt = Date.now();
      return {
        url: rawUrl,
        transport,
        reachable: false,
        status: 0,
        latencyMs: Math.max(0, probedAt - startedAt),
        error: message,
        probedAt,
      };
    };

    timer = setTimeout(() => {
      settle(failure('探测超时'));
    }, timeoutMs);

    if (!port) {
      settle(failure('UDP Tracker 缺少端口'));
      return;
    }

    try {
      socket = dgram.createSocket(host.includes(':') ? 'udp6' : 'udp4');
    } catch (error) {
      settle(
        failure(error instanceof Error ? error.message : 'UDP 不可用'),
      );
      return;
    }

    socket.on('message', (message) => {
      if (
        message.length >= 16 &&
        message.readUInt32BE(0) === ACTION_CONNECT &&
        message.readUInt32BE(4) === transactionId
      ) {
        const probedAt = Date.now();
        settle({
          url: rawUrl,
          transport,
          reachable: true,
          status: 0,
          latencyMs: Math.max(0, probedAt - startedAt),
          error: '',
          probedAt,
        });
        return;
      }
      settle(failure('UDP 响应格式非法'));
    });
    socket.on('error', (error: Error) => {
      settle(failure(error.message || 'UDP 探测失败'));
    });
    socket.connect(port, host, () => {
      if (settled) {
        return;
      }
      try {
        socket?.send(buildConnectRequest(transactionId));
      } catch (error) {
        settle(
          failure(error instanceof Error ? error.message : 'UDP 发送失败'),
        );
      }
    });
  });
};
