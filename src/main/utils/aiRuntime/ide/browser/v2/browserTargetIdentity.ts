// info 浏览器中继目标身份契约：主进程生成短时一次性凭证，仅受信原生主机消费

/** 浏览器中继目标浏览器标识 */
export type BrowserTargetBrowserId = 'chrome' | 'chromium' | 'edge' | 'brave' | 'helium';

/** 浏览器中继目标身份 */
export interface BrowserTargetIdentity {
  /** 用户选择的目标浏览器 */
  browserId: BrowserTargetBrowserId;
  /** 目标浏览器 profile 稳定键 */
  profileKey: string;
}

/** 受支持的浏览器标识 */
export const RELAY_TARGET_BROWSER_IDS: readonly BrowserTargetBrowserId[] = [
  'chrome',
  'chromium',
  'edge',
  'brave',
  'helium',
];

/** 凭证生成输入 */
export interface CreateRelayTargetBindingInput {
  /** 本次恢复目标标识 */
  targetId: string;
  /** 凭证过期时间 */
  expiresAt: number;
  /** 一次性 nonce */
  nonce: string;
  /** 目标身份 */
  identity: BrowserTargetIdentity;
}

/** 凭证校验输入 */
export interface VerifyRelayTargetBindingInput {
  /** 原生主机传递的凭证 */
  binding: string;
  /** 当前恢复目标期望的身份 */
  expected: BrowserTargetIdentity;
  /** 当前时间 */
  now: number;
}

/** 凭证校验成功结果 */
export type RelayTargetBindingVerified = {
  /** 是否通过 */
  ok: true;
  /** 凭证绑定的身份 */
  identity: BrowserTargetIdentity;
};

/** 凭证校验失败结果 */
export type RelayTargetBindingRejected = {
  /** 是否通过 */
  ok: false;
  /** 拒绝原因 */
  reason: 'expired' | 'mismatch' | 'reused' | 'malformed';
  /** 可解析时的身份 */
  identity?: BrowserTargetIdentity;
};

/** 凭证校验结果 */
export type RelayTargetBindingResult = RelayTargetBindingVerified | RelayTargetBindingRejected;

/** 凭证载荷 */
interface RelayTargetBindingPayload {
  targetId: string;
  expiresAt: number;
  nonce: string;
  identity: BrowserTargetIdentity;
}

/** 已消费 nonce 集合 */
const consumedNonces = new Set<string>();

/** 已消费 nonce 清理上限 */
const CONSUMED_NONCE_LIMIT = 1024;

/** 校验目标浏览器标识 */
function isBrowserTargetBrowserId(value: unknown): value is BrowserTargetBrowserId {
  return (
    value === 'chrome' ||
    value === 'chromium' ||
    value === 'edge' ||
    value === 'brave' ||
    value === 'helium'
  );
}

/** 校验凭证身份 */
export function isBrowserTargetIdentity(value: unknown): value is BrowserTargetIdentity {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return isBrowserTargetBrowserId(record.browserId) && typeof record.profileKey === 'string';
}

/** 编码 base64url 文本 */
function encodeBase64Url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

/** 解码 base64url 文本；格式非法时返回 null */
function decodeBase64Url(value: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    return null;
  }
  try {
    return Buffer.from(value, 'base64url').toString('utf8');
  } catch {
    return null;
  }
}

/** 清理超量的已消费 nonce */
function trimConsumedNonces(): void {
  if (consumedNonces.size >= CONSUMED_NONCE_LIMIT) {
    consumedNonces.clear();
  }
}

/**
 * 创建浏览器中继目标凭证
 * @param input 创建输入
 * @returns base64url 凭证
 */
export function createRelayTargetBinding(input: CreateRelayTargetBindingInput): string {
  const payload: RelayTargetBindingPayload = {
    targetId: input.targetId,
    expiresAt: input.expiresAt,
    nonce: input.nonce,
    identity: input.identity,
  };
  return encodeBase64Url(JSON.stringify(payload));
}

/**
 * 校验并消费浏览器中继目标凭证
 * @param input 校验输入
 * @returns 校验结果
 */
export function verifyRelayTargetBinding(input: VerifyRelayTargetBindingInput): RelayTargetBindingResult {
  const raw = decodeBase64Url(input.binding);
  if (!raw) {
    return { ok: false, reason: 'malformed' };
  }
  let payload: RelayTargetBindingPayload;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      typeof (parsed as Record<string, unknown>).targetId !== 'string' ||
      typeof (parsed as Record<string, unknown>).nonce !== 'string' ||
      typeof (parsed as Record<string, unknown>).expiresAt !== 'number' ||
      !Number.isFinite((parsed as Record<string, unknown>).expiresAt) ||
      !isBrowserTargetIdentity((parsed as Record<string, unknown>).identity)
    ) {
      return { ok: false, reason: 'malformed' };
    }
    payload = parsed as RelayTargetBindingPayload;
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (payload.expiresAt <= input.now) {
    consumedNonces.add(payload.nonce);
    return { ok: false, reason: 'expired' };
  }
  if (consumedNonces.has(payload.nonce)) {
    return { ok: false, reason: 'reused' };
  }
  trimConsumedNonces();
  consumedNonces.add(payload.nonce);
  const matched =
    payload.identity.browserId === input.expected.browserId &&
    payload.identity.profileKey === input.expected.profileKey;
  return matched
    ? { ok: true, identity: payload.identity }
    : { ok: false, reason: 'mismatch', identity: payload.identity };
}
