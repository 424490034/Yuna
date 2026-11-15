/**
 * responsesWebSocketRequestCore — Responses WebSocket 请求准备
 *
 * 与 fetch 链路同源的请求前置处理：
 * - 鉴权选择：复用鉴权池/轮次钉/粘性（选中兄弟账户时改写鉴权头）；
 * - provider 文件引用：占位 URL 改写为原生 file_id（与 fetch 改写同一实现）；
 * - 鉴权指纹：provider + 账号 Key + 鉴权头变体的不可逆 hash（作为连接池键一员）。
 * 代理与 trace 无法在 ws 物理通道上生效时，明确不启用 WebSocket（回退 fetch 链路），
 * 杜绝 WS 绕过代理/观测。
 */

import {
  createAuthRotationSelector,
  rewriteRequestKey,
  type AuthRotationOptions,
} from './authRotationFetch';
import {
  ANTHROPIC_FILES_BETA,
  rewriteProviderFileRequestBody,
} from './providerFileReferenceCore';
import { responsesWebSocketAuthFingerprint } from './responsesWebSocketAuthFingerprintCore';

/** WebSocket 不适用原因（需回退 fetch 链路） */
export type ResponsesWebSocketSkipReason = 'proxy' | 'trace';

/** WebSocket 可用性判定结果 */
export type ResponsesWebSocketEligibility =
  | { eligible: true }
  | { eligible: false; reason: ResponsesWebSocketSkipReason };

/**
 * 判定是否可用 WebSocket：代理与 trace 仅有 fetch 链路实现，
 * 配置存在时禁用 WS，避免绕过代理/观测。
 * 系统/PAC 代理由调用方探测后经 systemProxyActive 传入。
 */
export function resolveResponsesWebSocketEligibility(input: {
  proxyUrl?: string;
  traceEnabled: boolean;
  systemProxyActive?: boolean;
}): ResponsesWebSocketEligibility {
  if (input.proxyUrl?.trim() || input.systemProxyActive === true) {
    return { eligible: false, reason: 'proxy' };
  }
  if (input.traceEnabled) {
    return { eligible: false, reason: 'trace' };
  }
  return { eligible: true };
}

/** 请求准备入参 */
export interface PrepareResponsesWebSocketRequestInput {
  /** provider 标识 */
  provider: string;
  /** HTTP Responses 端点（Key 改写按 URL 查询参数兼容） */
  url: string;
  /** 当前配置主 Key */
  apiKey: string;
  /** 兄弟账户候选 Key */
  apiKeys?: readonly string[];
  /** 基础请求头（含主 Key 鉴权） */
  baseHeaders: Record<string, string>;
  /** 构建 wire 载荷（鉴权选择后执行，确保链式状态归属选中账号） */
  buildBody: () => Record<string, unknown>;
  /** 轮转选项（账号切换回调 / 主 Key 回收） */
  rotation?: AuthRotationOptions;
}

/** 请求准备结果 */
export interface PreparedResponsesWebSocketRequest {
  /** 应用选中账号后的连接 URL（可能含 ?key= 改写） */
  url: string;
  /** 应用选中账号后的请求头 */
  headers: Record<string, string>;
  /** 应用 provider 文件引用改写后的载荷 */
  payload: Record<string, unknown>;
  /** 本轮实际账号 Key */
  accountKey: string;
  /** 鉴权指纹（连接池键组成） */
  authFingerprint: string;
  /** 记录本轮成功（更新粘性） */
  markSuccess(): void;
  /** 记录本轮凭据失败（进入冷却，驱动后续轮转） */
  markFailure(): void;
}

/** 合并 Anthropic Files beta 头（保留既有取值） */
function withFilesBeta(headers: Headers): void {
  const existing = headers.get('anthropic-beta');
  if (!existing) {
    headers.set('anthropic-beta', ANTHROPIC_FILES_BETA);
    return;
  }
  if (!existing.split(',').map((value) => value.trim()).includes(ANTHROPIC_FILES_BETA)) {
    headers.set('anthropic-beta', `${existing},${ANTHROPIC_FILES_BETA}`);
  }
}

/** 应用 provider 文件引用改写（无占位时原样返回） */
function rewritePayload(body: Record<string, unknown>): {
  payload: Record<string, unknown>;
  needsAnthropicFilesBeta: boolean;
} {
  const rewritten = rewriteProviderFileRequestBody(JSON.stringify(body));
  if (!rewritten.changed) {
    return { payload: body, needsAnthropicFilesBeta: false };
  }
  return {
    payload: JSON.parse(rewritten.body) as Record<string, unknown>,
    needsAnthropicFilesBeta: rewritten.needsAnthropicFilesBeta,
  };
}

/**
 * 准备一轮 WebSocket 请求：选择鉴权 Key、改写文件引用、计算鉴权指纹。
 *
 * @param input 准备入参
 * @returns 请求头、载荷、账号与记账回调
 */
export function prepareResponsesWebSocketRequest(
  input: PrepareResponsesWebSocketRequestInput,
): PreparedResponsesWebSocketRequest {
  const candidateKeys = input.apiKeys?.length ? input.apiKeys : [input.apiKey];
  // info 主 Key 以请求实际主账户为准（候选顺序不保证主账户在首位）
  const selector = createAuthRotationSelector(input.provider, candidateKeys, {
    ...input.rotation,
    primaryKey: input.apiKey,
  });
  const selection = selector?.select();
  const accountKey = selection?.key ?? input.apiKey;

  const headers = new Headers(input.baseHeaders);
  let requestUrl = input.url;
  if (accountKey !== input.apiKey) {
    // info 选中兄弟账户：沿用 fetch 轮转的 Key 改写口径（头 + URL 查询参数）
    const keyRewrite = rewriteRequestKey(input.url, headers, input.apiKey, accountKey);
    keyRewrite.headers.forEach((value, name) => headers.set(name, value));
    requestUrl = keyRewrite.url;
  }

  const rewritten = rewritePayload(input.buildBody());
  if (rewritten.needsAnthropicFilesBeta) {
    withFilesBeta(headers);
  }

  const headerRecord: Record<string, string> = {};
  headers.forEach((value, name) => {
    headerRecord[name] = value;
  });

  return {
    url: requestUrl,
    headers: headerRecord,
    payload: rewritten.payload,
    accountKey,
    authFingerprint: responsesWebSocketAuthFingerprint({
      provider: input.provider,
      accountKey,
      headers: headerRecord,
    }),
    markSuccess: () => selector?.markSuccess(accountKey),
    markFailure: () => selector?.markFailure(accountKey),
  };
}
