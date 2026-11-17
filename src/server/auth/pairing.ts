import { randomBytes } from 'node:crypto';
import type { DeviceTokenStore, DeviceTokenRecord } from './deviceTokenStore';

/** 配对状态 */
export type PairingStatus = 'pending' | 'approved' | 'denied' | 'expired';

/** 配对请求 */
export interface PairingRequest {
  /** 请求标识 */
  requestId: string;
  /** 用户码 */
  userCode: string;
  /** 客户端名称 */
  clientName: string;
  /** 设备标识 */
  deviceId: string;
  /** 创建时间 */
  createdAt: number;
  /** 过期时间 */
  expiresAt: number;
  /** 当前状态 */
  status: PairingStatus;
  /** 已签发但未领取的令牌 */
  token?: string;
  /** 已签发的设备记录 */
  issued?: DeviceTokenRecord;
  /** 令牌是否已领取 */
  tokenDelivered: boolean;
}

/** 配对服务选项 */
export interface PairingServiceOptions {
  /** 设备令牌存储 */
  store: DeviceTokenStore;
  /** 时间源 */
  now?: () => number;
  /** 配对有效期 */
  ttlMs?: number;
  /** 时间窗口 */
  windowMs?: number;
  /** 窗口内最大请求数 */
  maxRequests?: number;
}

/** 配对错误 */
export class PairingError extends Error {
  /** HTTP 状态码 */
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'PairingError';
    this.status = status;
  }
}

/** 默认有效期 5 分钟 */
const DEFAULT_TTL_MS = 5 * 60 * 1000;
/** 默认时间窗口 60 秒 */
const DEFAULT_WINDOW_MS = 60 * 1000;
/** 默认窗口内请求上限 */
const DEFAULT_MAX_REQUESTS = 10;
/** 用户码字母表 */
const USER_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * 生成用户码
 * @returns XXXX-XXXX 格式用户码
 */
const createUserCode = (): string => {
  const bytes = randomBytes(8);
  const chars = Array.from(bytes, (byte) => USER_CODE_ALPHABET[byte % USER_CODE_ALPHABET.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
};

/** 生成设备码 */
const createDeviceId = (): string => randomBytes(16).toString('base64url');

/**
 * 创建设备配对服务
 * @param options 选项
 * @returns 配对服务
 */
export const createPairingService = (options: PairingServiceOptions) => {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const maxRequests = options.maxRequests ?? DEFAULT_MAX_REQUESTS;
  const requests = new Map<string, PairingRequest>();
  let recent: number[] = [];

  /** 清理过期请求 */
  const prune = (): void => {
    const timestamp = now();
    for (const [requestId, request] of requests) {
      if (request.expiresAt <= timestamp) {
        request.status = 'expired';
        request.token = undefined;
        requests.delete(requestId);
      }
    }
  };

  /** 限流检查 */
  const enforceRateLimit = (): void => {
    const timestamp = now();
    recent = recent.filter((item) => timestamp - item < windowMs);
    if (recent.length >= maxRequests) {
      throw new PairingError('配对请求过于频繁', 429);
    }
    recent.push(timestamp);
  };

  /** 读取请求 */
  const requireRequest = (requestId: string): PairingRequest => {
    prune();
    const request = requests.get(requestId);
    if (!request) {
      throw new PairingError('配对请求不存在或已过期', 404);
    }
    return request;
  };

  return {
    /** 发起配对 */
    request(input: { clientName: string; deviceId?: string }): PairingRequest {
      enforceRateLimit();
      prune();
      const timestamp = now();
      const request: PairingRequest = {
        requestId: randomBytes(32).toString('base64url'),
        userCode: createUserCode(),
        clientName: input.clientName.trim().slice(0, 80) || 'device',
        deviceId: input.deviceId?.trim() || createDeviceId(),
        createdAt: timestamp,
        expiresAt: timestamp + ttlMs,
        status: 'pending',
        tokenDelivered: false,
      };
      requests.set(request.requestId, request);
      return { ...request };
    },
    /** 读取待审批列表 */
    listPending(): PairingRequest[] {
      prune();
      return [...requests.values()]
        .filter((request) => request.status === 'pending')
        .map((request) => ({ ...request }));
    },
    /** 审批配对 */
    approve(requestId: string): PairingRequest {
      prune();
      const request = requireRequest(requestId);
      if (request.status !== 'pending') {
        throw new PairingError('配对请求不在待审批状态', 409);
      }
      const issued = options.store.issue({ name: request.clientName });
      request.token = issued.token;
      request.issued = issued.record;
      request.status = 'approved';
      request.tokenDelivered = false;
      request.expiresAt = now() + 60 * 1000;
      return { ...request };
    },
    /** 拒绝配对 */
    deny(requestId: string): PairingRequest {
      prune();
      const request = requireRequest(requestId);
      if (request.status !== 'pending') {
        throw new PairingError('配对请求不在待审批状态', 409);
      }
      request.status = 'denied';
      return { ...request };
    },
    /** 轮询配对结果 */
    poll(requestId: string): {
      status: PairingStatus;
      token?: string;
      expiresAt?: number;
    } {
      prune();
      const request = requests.get(requestId);
      if (!request) {
        throw new PairingError('配对请求不存在或已过期', 404);
      }
      if (request.status !== 'approved' || !request.token || request.tokenDelivered) {
        return { status: request.status, expiresAt: request.expiresAt };
      }
      const token = request.token;
      request.token = undefined;
      request.issued = undefined;
      request.tokenDelivered = true;
      return { status: 'approved', token, expiresAt: request.expiresAt };
    },
  };
};

/** 配对服务类型 */
export type PairingService = ReturnType<typeof createPairingService>;
