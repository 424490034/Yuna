import { createSocket } from 'node:dgram';
import { randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

/** Tracker 协议类型 */
export type TrackerProtocol = 'http' | 'https' | 'udp' | 'other';

/** Tracker 探测结果 */
export interface TrackerProbeResult {
  /** Tracker 地址 */
  url: string;
  /** 协议类型 */
  protocol: TrackerProtocol;
  /** 是否可达 */
  reachable: boolean;
  /** HTTP 状态码，UDP 为 0 */
  statusCode: number;
  /** 响应延迟（毫秒） */
  latencyMs: number;
  /** 错误信息 */
  error: string;
}

/** Tracker 探测选项 */
export interface TrackerProbeOptions {
  /** 单个 Tracker 超时（毫秒） */
  timeoutMs?: number;
  /** 并发数量 */
  concurrency?: number;
}

/** 默认超时时间 */
const DEFAULT_TIMEOUT = 5000;
/** 默认并发数量 */
const DEFAULT_CONCURRENCY = 5;
/** UDP 连接协议标识 */
const UDP_PROTOCOL_ID = 0x41727101980n;

/**
 * 读取 Tracker 协议
 * @param url Tracker 地址
 * @returns 协议类型
 */
export const getTrackerProtocol = (url: string): TrackerProtocol => {
  try {
    const { protocol } = new URL(url);
    if (protocol === 'http:') {
      return 'http';
    }
    if (protocol === 'https:') {
      return 'https';
    }
    if (protocol === 'udp:') {
      return 'udp';
    }
    return 'other';
  } catch {
    return 'other';
  }
};

/**
 * 解析 UDP Tracker 连接响应
 * @param buffer 响应数据
 * @param transactionId 事务标识
 * @returns 是否连接成功与错误信息
 */
export const parseUdpConnectResponse = (
  buffer: Buffer,
  transactionId: number,
): { ok: boolean; error: string } => {
  if (buffer.length < 16) {
    return { ok: false, error: 'UDP Tracker 响应长度不足' };
  }
  const action = buffer.readUInt32BE(0);
  const responseTransactionId = buffer.readUInt32BE(4);
  if (action !== 0) {
    return { ok: false, error: `UDP Tracker 返回动作 ${action}` };
  }
  if (responseTransactionId !== transactionId) {
    return { ok: false, error: 'UDP Tracker 事务标识不匹配' };
  }
  return { ok: true, error: '' };
};

/**
 * 探测 HTTP(S) Tracker
 * @param url Tracker 地址
 * @param protocol 协议类型
 * @param timeoutMs 超时时间
 * @returns 探测结果
 */
const probeHttpTracker = (
  url: string,
  protocol: 'http' | 'https',
  timeoutMs: number,
): Promise<TrackerProbeResult> =>
  new Promise((resolve) => {
    const startedAt = Date.now();
    const timerRef: { current?: NodeJS.Timeout } = {};
    let settled = false;

    /** 完成探测 */
    const finish = (patch: Partial<TrackerProbeResult>) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      resolve({
        url,
        protocol,
        reachable: false,
        statusCode: 0,
        latencyMs: Date.now() - startedAt,
        error: '',
        ...patch,
      });
    };

    const transport = protocol === 'https' ? httpsRequest : httpRequest;
    const request = transport(
      url,
      {
        method: 'GET',
        headers: {
          'User-Agent': 'Yuna-Tracker-Probe',
          Accept: '*/*',
        },
      },
      (response) => {
        const statusCode = response.statusCode ?? 0;
        finish({
          reachable: statusCode > 0,
          statusCode,
          error: statusCode > 0 ? '' : '未收到 HTTP 状态码',
        });
        response.resume();
        request.destroy();
      },
    );

    timerRef.current = setTimeout(() => {
      request.destroy(new Error('连接超时'));
    }, timeoutMs);

    request.on('error', (error) => {
      finish({ error: error.message });
    });
    request.end();
  });

/**
 * 探测 UDP Tracker
 * @param url Tracker 地址
 * @param timeoutMs 超时时间
 * @returns 探测结果
 */
const probeUdpTracker = (
  url: string,
  timeoutMs: number,
): Promise<TrackerProbeResult> =>
  new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    let socket: ReturnType<typeof createSocket> | undefined;

    /** 完成探测 */
    const finish = (patch: Partial<TrackerProbeResult>) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      socket?.close();
      resolve({
        url,
        protocol: 'udp',
        reachable: false,
        statusCode: 0,
        latencyMs: Date.now() - startedAt,
        error: '',
        ...patch,
      });
    };

    try {
      const parsed = new URL(url);
      const port = Number(parsed.port || '80');
      const transactionId = randomBytes(4).readUInt32BE(0);
      const requestBuffer = Buffer.alloc(16);
      requestBuffer.writeBigUInt64BE(UDP_PROTOCOL_ID, 0);
      requestBuffer.writeUInt32BE(0, 8);
      requestBuffer.writeUInt32BE(transactionId, 12);

      socket = createSocket(parsed.hostname.includes(':') ? 'udp6' : 'udp4');
      socket.on('message', (message) => {
        const parsedResult = parseUdpConnectResponse(message, transactionId);
        finish({
          reachable: parsedResult.ok,
          error: parsedResult.error,
        });
      });
      socket.on('error', (error) => {
        finish({ error: error.message });
      });
      timer = setTimeout(() => {
        finish({ error: 'UDP Tracker 连接超时' });
      }, timeoutMs);
      socket.send(requestBuffer, port, parsed.hostname, (error) => {
        if (error) {
          finish({ error: error.message });
        }
      });
    } catch (error) {
      finish({ error: (error as Error).message });
    }
  });

/**
 * 探测单个 Tracker
 * @param url Tracker 地址
 * @param timeoutMs 超时时间
 * @returns 探测结果
 */
export const probeTracker = async (
  url: string,
  timeoutMs = DEFAULT_TIMEOUT,
): Promise<TrackerProbeResult> => {
  const protocol = getTrackerProtocol(url);
  if (protocol === 'http' || protocol === 'https') {
    return probeHttpTracker(url, protocol, timeoutMs);
  }
  if (protocol === 'udp') {
    return probeUdpTracker(url, timeoutMs);
  }
  return {
    url,
    protocol,
    reachable: false,
    statusCode: 0,
    latencyMs: 0,
    error: '暂不支持该 Tracker 协议',
  };
};

/**
 * 批量探测 Tracker
 * @param urls Tracker 地址列表
 * @param options 探测选项
 * @returns 探测结果列表
 */
export const probeTrackers = async (
  urls: string[],
  options: TrackerProbeOptions = {},
): Promise<TrackerProbeResult[]> => {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT;
  const concurrency = Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY);
  const uniqueUrls = [
    ...new Set(urls.map((url) => url.trim()).filter(Boolean)),
  ];
  const results: TrackerProbeResult[] = new Array(uniqueUrls.length);

  /** 按并发窗口探测剩余地址 */
  const run = async (index: number): Promise<void> => {
    if (index >= uniqueUrls.length) {
      return;
    }
    results[index] = await probeTracker(uniqueUrls[index], timeoutMs);
    await run(index + concurrency);
  };

  await Promise.all(
    Array.from(
      { length: Math.min(concurrency, uniqueUrls.length) },
      (_, index) => run(index),
    ),
  );

  return results;
};
