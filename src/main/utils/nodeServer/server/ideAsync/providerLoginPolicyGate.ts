/**
 * provider 登录策略门：OAuth/授权发起前的统一拦截。
 *
 * 口径：
 * - provider 已停用 → 直接返回停用错误，不进入授权流程；
 * - 配置登录风险且未确认 → 返回风险未确认与风险文案，由调用方确认后重试；
 * - 无策略时放行，保持既有登录行为不变。
 */

import {
  assertProviderEnabled,
  assertProviderLoginConfirmed,
  PROVIDER_DISABLED_CODE,
  PROVIDER_LOGIN_WARNING_UNCONFIRMED_CODE,
  ProviderDisabledError,
  ProviderLoginWarningRequiredError,
} from '../../../aiRuntime/core/providerPolicyCore';

/** 登录策略拦截响应 */
export interface ProviderLoginGuardRejection {
  /** 失败 */
  ok: false;
  /** 稳定错误 code */
  error: string;
  /** 可读错误文案 */
  message: string;
  /** 登录风险文案（仅风险未确认时携带） */
  loginWarning?: string;
}

/** 登录策略门结果 */
export type ProviderLoginGuardResult =
  | { ok: true }
  | ProviderLoginGuardRejection;

/**
 * 登录前策略校验
 *
 * @param input provider id、别名与用户是否已确认风险
 * @returns 放行或拦截响应
 */
export function guardProviderLogin(input: {
  /** 待登录的 provider id */
  providerId: string;
  /** 别名（如已有账户 id） */
  aliases?: readonly string[];
  /** 用户是否已确认风险 */
  confirmed: boolean;
}): ProviderLoginGuardResult {
  try {
    assertProviderEnabled(input.providerId, input.aliases ?? []);
    assertProviderLoginConfirmed({
      providerId: input.providerId,
      aliases: input.aliases ?? [],
      confirmed: input.confirmed,
    });
    return { ok: true };
  } catch (error) {
    if (error instanceof ProviderDisabledError) {
      return {
        ok: false,
        error: PROVIDER_DISABLED_CODE,
        message: error.message,
      };
    }
    if (error instanceof ProviderLoginWarningRequiredError) {
      return {
        ok: false,
        error: PROVIDER_LOGIN_WARNING_UNCONFIRMED_CODE,
        message: error.message,
        loginWarning: error.warning,
      };
    }
    throw error;
  }
}
