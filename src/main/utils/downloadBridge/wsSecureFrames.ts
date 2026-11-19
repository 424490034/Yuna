import crypto from 'node:crypto';
import {
  concat,
  fromBase64Url,
  os2ip,
  sha256,
  toBase64Url,
} from '../../../shared/secureBridge/canonical';
import { LABEL_W_SALT, PROTOCOL_ID } from '../../../shared/secureBridge/protocol';
import { EDWARDS25519_GROUP } from '../../../shared/secureBridge/spake2';
import { buildAad } from '../../../shared/secureBridge/transcript';

/** 本地安全桥 WebSocket 子协议 */
export const WS_SECURE_SUBPROTOCOL = 'yuna-download-bridge.v2';

/** 本地安全桥协议版本 */
export const WS_SECURE_PROTOCOL_VERSION = 2;

/** 旧版本地桥子协议 */
export const WS_LEGACY_SUBPROTOCOL = 'yuna-download-bridge.v1';

/** 握手随机数字节数 */
const HANDSHAKE_NONCE_BYTES = 32;

/** 握手挑战有效期 */
export const WS_CHALLENGE_TTL_MS = 10_000;

/** 握手失败窗口 */
export const WS_FAILURE_WINDOW_MS = 60_000;

/** 握手失败次数上限 */
export const WS_FAILURE_LIMIT = 5;

/** 本地桥关闭码 */
export const WS_CLOSE_CODES = {
  /** 鉴权超时 */
  authTimeout: { code: 4008, reason: 'auth-timeout' },
  /** 握手帧不合法 */
  invalidHandshake: { code: 4101, reason: 'invalid-handshake' },
  /** 信封校验失败 */
  envelopeViolation: { code: 4102, reason: 'envelope-violation' },
  /** 扩展来源被拒绝 */
  originRejected: { code: 4103, reason: 'origin-rejected' },
  /** 客户端凭据无效 */
  credentialsRejected: { code: 4104, reason: 'credentials-rejected' },
  /** 确认值不匹配 */
  authenticationFailed: { code: 4105, reason: 'authentication-failed' },
  /** 握手挑战过期 */
  challengeExpired: { code: 4106, reason: 'challenge-expired' },
  /** 旧协议被拒绝 */
  legacyProtocol: { code: 4107, reason: 'legacy-protocol-rejected' },
  /** 需要轮换密钥 */
  rekeyRequired: { code: 4108, reason: 'rekey-required' },
  /** 客户端已被撤销 */
  clientRevoked: { code: 4109, reason: 'client-revoked' },
  /** 协议版本不受支持 */
  unsupportedVersion: { code: 4110, reason: 'unsupported-protocol-version' },
  /** 失败次数过多 */
  tooManyFailures: { code: 4111, reason: 'too-many-failures' },
} as const;

/** 关闭信息 */
export interface WsCloseInfo {
  /** 关闭码 */
  code: number;
  /** 关闭原因 */
  reason: string;
}

/** 解析 JSON 对象帧 */
export const parseFrameObject = (
  raw: string,
): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
};

/** 读取受限字符串字段 */
const readString = (
  record: Record<string, unknown>,
  key: string,
  maxLength: number,
): string | null => {
  const value = record[key];
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }
  return value.length <= maxLength ? value : null;
};

/** 读取固定长度 base64url 字段 */
const readBytes = (
  record: Record<string, unknown>,
  key: string,
  length: number,
): Uint8Array | null => {
  const value = record[key];
  if (typeof value !== 'string') {
    return null;
  }
  try {
    const bytes = fromBase64Url(value);
    return bytes.length === length ? bytes : null;
  } catch {
    return null;
  }
};

/** 安全握手请求帧 */
export interface SecureHelloFrame {
  type: 'secureHello';
  protocolVersion: number;
  clientId: string;
}

/** 解析安全握手请求帧 */
export const parseSecureHello = (
  record: Record<string, unknown>,
): SecureHelloFrame | null => {
  if (record.type !== 'secureHello') {
    return null;
  }
  const clientId = readString(record, 'clientId', 128);
  if (!clientId || typeof record.protocolVersion !== 'number') {
    return null;
  }
  return {
    type: 'secureHello',
    protocolVersion: record.protocolVersion,
    clientId,
  };
};

/** 解析 PAKE 份额帧 */
export const parsePakeShare = (
  record: Record<string, unknown>,
): Uint8Array | null =>
  record.type === 'securePakeA' ? readBytes(record, 'share', 32) : null;

/** 解析确认帧 */
export const parseConfirmFrame = (
  record: Record<string, unknown>,
): Uint8Array | null => {
  if (record.type !== 'secureConfirmA') {
    return null;
  }
  return readBytes(record, 'mac', 32);
};

/** 生成随机 nonce */
export const createPairNonce = (
  randomBytes: (length: number) => Uint8Array = crypto.randomBytes,
): string => toBase64Url(randomBytes(HANDSHAKE_NONCE_BYTES));

/** 构造本地桥握手的附加数据 */
export const buildSecureAad = (input: {
  pairNonce: string;
  clientId: string;
  origin: string;
}): Uint8Array =>
  buildAad({
    protocolVersion: WS_SECURE_PROTOCOL_VERSION,
    pairNonce: input.pairNonce,
    bindingKey: Buffer.from(input.clientId, 'utf8'),
    digest: sha256(Buffer.from(input.origin, 'utf8')),
  });

/** 由令牌摘要与配对 nonce 异步派生 PAKE 口令标量 */
export const deriveTokenScalar = (
  tokenHash: string,
  pairNonce: string,
): Promise<bigint> =>
  new Promise<bigint>((resolve, reject) => {
    const salt = concat(
      Buffer.from(PROTOCOL_ID, 'utf8'),
      Buffer.from(LABEL_W_SALT, 'utf8'),
      Buffer.from(pairNonce, 'utf8'),
    );
    crypto.scrypt(
      tokenHash,
      Buffer.from(salt),
      64,
      { N: 16384, r: 8, p: 1 },
      (error, derived) => {
        if (error) {
          reject(error);
          return;
        }
        const scalar = os2ip(new Uint8Array(derived)) % EDWARDS25519_GROUP.order;
        if (scalar === 0n) {
          reject(new Error('derived scalar is zero'));
          return;
        }
        resolve(scalar);
      },
    );
  });

/** 对时间受限的失败窗口计数 */
export class SecureFailureTracker {
  private readonly failures = new Map<string, number[]>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** 是否已锁定 */
  isLocked(clientId: string): boolean {
    return this.recent(clientId).length >= WS_FAILURE_LIMIT;
  }

  /** 记录一次失败并返回是否锁定 */
  record(clientId: string): boolean {
    const recent = this.recent(clientId);
    recent.push(this.now());
    this.failures.set(clientId, recent);
    return recent.length >= WS_FAILURE_LIMIT;
  }

  /** 成功后清空计数 */
  reset(clientId: string): void {
    this.failures.delete(clientId);
  }

  /** 读取窗口内失败时间 */
  private recent(clientId: string): number[] {
    const threshold = this.now() - WS_FAILURE_WINDOW_MS;
    return (this.failures.get(clientId) ?? []).filter(
      (item) => item >= threshold,
    );
  }
}
