/**
 * providerTokenRefreshErrorCore — OAuth 刷新失败的结构化判决（纯逻辑）
 *
 * 判决位（dead-grant / invalid_scope / org 拒绝 / revoked）供上层映射
 * 禁用、退避、组织隔离与 auth-recovery，不依赖错误文案正则。
 */

/** 判定授权彻底死亡的错误码（可被 account_on_hold 描述豁免） */
const DEAD_GRANT_CODES: ReadonlySet<string> = new Set(['invalid_grant']);

/** 账号被冻结时不能判死（用户仍可申诉恢复） */
const DEAD_GRANT_EXCEPT_DESCRIPTION = 'account_on_hold';

/** 判定授权彻底死亡：400/401 + 配置的死亡码 + 非 account_on_hold */
export function isDeadGrant(
  status: number | undefined,
  code: string | undefined,
  description: string | undefined,
): boolean {
  return (
    (status === 400 || status === 401) &&
    code !== undefined &&
    DEAD_GRANT_CODES.has(code) &&
    description !== DEAD_GRANT_EXCEPT_DESCRIPTION
  );
}

/** 判定组织策略拒绝（登录所在组织不允许 OAuth 推理） */
export function isOrgPolicyRefusal(
  status: number | undefined,
  code: string | undefined,
  description: string | undefined,
  text: string | undefined,
): boolean {
  if (status !== 403) return false;
  const haystack = `${code ?? ''} ${description ?? ''} ${text ?? ''}`;
  return /oauth_not_allowed_for_organization|not\s+allowed\s+for\s+(?:this\s+)?organization/i.test(
    haystack,
  );
}

/** 判定 access token 被撤销（403 revoked 走 auth-recovery） */
export function isRevokedRefusal(status: number | undefined, text: string | undefined): boolean {
  return status === 403 && /oauth\s+token\s+has\s+been\s+revoked/i.test(text ?? '');
}

/**
 * 结构化刷新错误：携带 HTTP 状态、RFC 6749 错误码与判决位。
 */
export class ProviderTokenRefreshError extends Error {
  /** HTTP 状态码 */
  readonly status?: number;
  /** RFC 6749 错误码 */
  readonly code?: string;
  /** 错误描述（invalid_grant 的 account_on_hold 等） */
  readonly description?: string;
  /** 授权是否确定死亡（dead-grant） */
  readonly definitive: boolean;
  /** 是否命中 scope 被拒（可去 scope 重试） */
  readonly invalidScope: boolean;
  /** 是否组织策略拒绝（7 天隔离） */
  readonly orgPolicyBlocked: boolean;
  /** 是否 access token 被撤销（auth-recovery） */
  readonly revoked: boolean;

  constructor(input: {
    message: string;
    status?: number;
    code?: string;
    description?: string;
    text?: string;
  }) {
    super(input.message);
    this.name = 'ProviderTokenRefreshError';
    this.status = input.status;
    this.code = input.code;
    this.description = input.description;
    this.invalidScope = input.status === 400 && input.code === 'invalid_scope';
    this.definitive = isDeadGrant(input.status, input.code, input.description);
    this.orgPolicyBlocked = isOrgPolicyRefusal(
      input.status,
      input.code,
      input.description,
      input.text,
    );
    this.revoked = !this.orgPolicyBlocked && isRevokedRefusal(input.status, input.text);
  }
}
