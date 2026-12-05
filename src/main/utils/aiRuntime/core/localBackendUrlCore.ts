/**
 * localBackendUrlCore — 本地推理后端 URL 与空凭据判定纯核心
 *
 * 口径：仅回环地址（localhost / 127.0.0.1 / [::1]）视为本地后端；
 * 本地后端允许空 API Key，并以 local 占位满足 OpenAI 兼容客户端要求。
 */

/** 回环主机判定（可带端口） */
const LOCAL_BACKEND_HOST_PATTERN = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/** 判断 baseURL 是否指向本机回环服务 */
export function isLocalBackendBaseUrl(baseUrl: string | undefined): boolean {
  if (!baseUrl) {
    return false;
  }
  try {
    return LOCAL_BACKEND_HOST_PATTERN.test(new URL(baseUrl).host);
  } catch {
    return false;
  }
}

/** 解析 Provider API Key：回环地址空 Key 使用 local 占位，其余保持原值 */
export function resolveProviderApiKey(
  apiKey: string | undefined,
  baseUrl: string | undefined,
  isLocal: (url: string | undefined) => boolean = isLocalBackendBaseUrl,
): string {
  const trimmed = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (trimmed) {
    return trimmed;
  }
  return isLocal(baseUrl) ? 'local' : '';
}
