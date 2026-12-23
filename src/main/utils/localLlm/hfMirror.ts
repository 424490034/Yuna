/**
 * Hugging Face 域名回退：主域请求失败时改用镜像域重试。
 *
 * 背景：部分网络环境无法直连 huggingface.co，但镜像域可达；
 * 所有对主域的 API 与下载请求都应具备自动回退能力，用户取消除外。
 */

// Hugging Face 主域
export const HF_ORIGIN = 'https://huggingface.co';

// Hugging Face 镜像域
export const HF_MIRROR_ORIGIN = 'https://hf-mirror.com';

// 把主域 URL 换成镜像域；非主域 URL 原样返回
export function toHfMirrorUrl(url: string): string {
  if (!url.startsWith(HF_ORIGIN)) {
    return url;
  }
  return HF_MIRROR_ORIGIN + url.slice(HF_ORIGIN.length);
}

// 请求是否因取消而中止
function isAborted(signal?: AbortSignal | null): boolean {
  return signal?.aborted === true;
}

// 先请求主域；异常或非 2xx 时用镜像域重试一次，返回最后一次的响应
export async function fetchWithHfFallback(
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>,
  url: string,
  init?: RequestInit,
): Promise<Response> {
  let firstError: unknown = null;
  let first: Response | null = null;
  try {
    first = await fetchImpl(url, init);
  } catch (error) {
    if (isAborted(init?.signal)) {
      throw error;
    }
    firstError = error;
  }
  if (first !== null && (first.ok || isAborted(init?.signal))) {
    return first;
  }
  const mirror = toHfMirrorUrl(url);
  if (mirror === url) {
    if (first !== null) {
      return first;
    }
    throw firstError;
  }
  return fetchImpl(mirror, init);
}
