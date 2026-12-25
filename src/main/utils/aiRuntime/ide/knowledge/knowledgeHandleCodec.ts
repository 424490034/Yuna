/**
 * knowledgeHandleCodec — 知识库读取句柄签发与校验
 *
 * 句柄格式：k1.<base64url(payload)>.<base64url(HMAC-SHA256(payload))>；
 * payload 绑定会话（threadId）、知识库 ID 与知识项 ID。密钥为进程内随机密钥，
 * 进程重启后旧句柄自然失效，模型必须重新检索获得句柄。
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// info 句柄前缀与版本号
const HANDLE_VERSION = 1;
const HANDLE_PREFIX = 'k1';
// info 密钥最小字节数
const MIN_SECRET_BYTES = 32;
// info 校验失败错误码
export type KnowledgeHandleErrorCode =
  | 'REFERENCE_FORMAT_INVALID'
  | 'REFERENCE_SIGNATURE_MISMATCH'
  | 'REFERENCE_SESSION_MISMATCH'
  | 'REFERENCE_PAYLOAD_INVALID';

// info 句柄载荷
export interface KnowledgeHandlePayload {
  /** 版本 */
  v: 1;
  /** 所属会话（threadId） */
  sessionId: string;
  /** 知识库 ID */
  knowledgeBaseId: number;
  /** 知识项 ID */
  itemId: string;
}

// info 校验结果
export type KnowledgeHandleVerifyResult =
  | { ok: true; payload: KnowledgeHandlePayload }
  | { ok: false; code: KnowledgeHandleErrorCode; message: string };

// info 校验载荷形状
function isHandlePayload(value: unknown): value is KnowledgeHandlePayload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.v === HANDLE_VERSION &&
    typeof record.sessionId === 'string' &&
    record.sessionId.length > 0 &&
    typeof record.knowledgeBaseId === 'number' &&
    Number.isFinite(record.knowledgeBaseId) &&
    typeof record.itemId === 'string' &&
    record.itemId.length > 0
  );
}

// info 重新检索提示语
const RETRY_HINT = '请重新检索（knowledge_search）获取新的句柄';

/**
 * 会话绑定的知识库句柄编解码器
 */
export class KnowledgeHandleCodec {
  // info 进程内 HMAC 密钥
  private readonly secret: Buffer;

  constructor(secret?: Buffer) {
    // info 未传密钥时随机生成；传入密钥必须至少 32 字节
    this.secret = secret ?? randomBytes(MIN_SECRET_BYTES);
    if (this.secret.length < MIN_SECRET_BYTES) {
      throw new Error('knowledge handle secret must contain at least 32 bytes');
    }
  }

  // info 计算签名（base64url）
  private signPayload(payload: string): string {
    return createHmac('sha256', this.secret).update(payload).digest('base64url');
  }

  /**
   * 为知识项签发会话绑定句柄
   * @param sessionId 当前会话 threadId
   * @param knowledgeBaseId 知识库 ID
   * @param itemId 知识项 ID
   * @returns k1 句柄
   */
  sign(sessionId: string, knowledgeBaseId: number, itemId: string): string {
    // info 组装并校验载荷
    const payload: KnowledgeHandlePayload = {
      v: HANDLE_VERSION,
      sessionId,
      knowledgeBaseId,
      itemId,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    return `${HANDLE_PREFIX}.${encoded}.${this.signPayload(encoded)}`;
  }

  /**
   * 校验并解码句柄
   * @param handle 模型传入的句柄
   * @param sessionId 当前会话 threadId
   * @returns 校验结果（失败携带明确中文提示）
   */
  verify(handle: string, sessionId: string): KnowledgeHandleVerifyResult {
    const trimmed = typeof handle === 'string' ? handle.trim() : '';
    const parts = trimmed.split('.');
    // info 必须为三段且前缀正确、载荷与签名 base64url
    if (
      parts.length !== 3 ||
      parts[0] !== HANDLE_PREFIX ||
      !/^[A-Za-z0-9_-]+$/u.test(parts[1] ?? '') ||
      !/^[A-Za-z0-9_-]{43}$/u.test(parts[2] ?? '')
    ) {
      return {
        ok: false,
        code: 'REFERENCE_FORMAT_INVALID',
        message: `无效的知识句柄格式，${RETRY_HINT}`,
      };
    }
    const payload = parts[1] as string;
    const signature = parts[2] as string;
    // info 恒时比较签名
    const expected = Buffer.from(this.signPayload(payload), 'base64url');
    let actual: Buffer;
    try {
      actual = Buffer.from(signature, 'base64url');
    } catch {
      return {
        ok: false,
        code: 'REFERENCE_SIGNATURE_MISMATCH',
        message: `知识句柄签名无效，${RETRY_HINT}`,
      };
    }
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return {
        ok: false,
        code: 'REFERENCE_SIGNATURE_MISMATCH',
        message: `知识句柄签名不匹配或已过期，${RETRY_HINT}`,
      };
    }
    // info 解析载荷并校验字段
    let decoded: unknown;
    try {
      decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      return {
        ok: false,
        code: 'REFERENCE_PAYLOAD_INVALID',
        message: `知识句柄载荷无效，${RETRY_HINT}`,
      };
    }
    if (!isHandlePayload(decoded)) {
      return {
        ok: false,
        code: 'REFERENCE_PAYLOAD_INVALID',
        message: `知识句柄缺少必需字段，${RETRY_HINT}`,
      };
    }
    // info 会话不匹配拒绝（跨会话不可复用）
    if (decoded.sessionId !== sessionId) {
      return {
        ok: false,
        code: 'REFERENCE_SESSION_MISMATCH',
        message: `知识句柄不属于当前会话，${RETRY_HINT}`,
      };
    }
    return { ok: true, payload: decoded };
  }
}

// info 进程级单例（首次使用惰性创建，保证同进程句柄共享）
let processCodec: KnowledgeHandleCodec | null = null;

/**
 * 获取进程级句柄编解码器单例
 * @returns 编解码器实例
 */
export function getKnowledgeHandleCodec(): KnowledgeHandleCodec {
  if (processCodec === null) {
    processCodec = new KnowledgeHandleCodec();
  }
  return processCodec;
}

/**
 * 重置进程级句柄编解码器（仅测试用：模拟进程重启密钥失效）
 * @returns 新的编解码器实例
 */
export function resetKnowledgeHandleCodecForTest(): KnowledgeHandleCodec {
  processCodec = new KnowledgeHandleCodec();
  return processCodec;
}
