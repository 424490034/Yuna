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

// 主域网络层失败的熔断截止时间戳：期内请求直接优先镜像，避免每次先等主域超时
let mirrorPreferredUntil = 0;

// 熔断时长：5 分钟
const MIRROR_PREFER_MS = 5 * 60 * 1000;

// 记录主域网络层失败，开启或延长熔断
function preferMirrorForAWhile(): void {
  mirrorPreferredUntil = Date.now() + MIRROR_PREFER_MS;
}

// 重置镜像熔断（测试与手动恢复使用）
export function resetHfMirrorPreference(): void {
  mirrorPreferredUntil = 0;
}

// 手动设置的模型源优先顺序；null 表示自动（主域优先 + 熔断回退）
let manualOrder: 'hf-first' | 'mirror-first' | null = null;

// 设置手动源顺序（网络体检后由用户确认生效）
export function setHfManualOrder(order: 'hf-first' | 'mirror-first' | null): void {
  manualOrder = order;
}

// 读取当前手动源顺序模式
export function getHfManualOrder(): 'hf-first' | 'mirror-first' | 'auto' {
  return manualOrder ?? 'auto';
}

// 当前是否镜像优先（供文件下载器决定主/备地址顺序）
export function isHfMirrorFirst(): boolean {
  if (manualOrder) {
    return manualOrder === 'mirror-first';
  }
  return Date.now() < mirrorPreferredUntil;
}

// 主域与镜像按序尝试：熔断期镜像优先，否则主域优先；主域异常或非 2xx 时回退另一个
export async function fetchWithHfFallback(
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>,
  url: string,
  init?: RequestInit,
): Promise<Response> {
  const mirror = toHfMirrorUrl(url);
  if (mirror === url) {
    return fetchImpl(url, init);
  }
  const preferMirror = isHfMirrorFirst();
  const order = preferMirror ? [mirror, url] : [url, mirror];
  let lastError: unknown = null;
  let lastResponse: Response | null = null;
  for (const [index, target] of order.entries()) {
    try {
      const response = await fetchImpl(target, init);
      if (response.ok) {
        // 主域恢复成功则解除熔断
        if (target === url) {
          mirrorPreferredUntil = 0;
        }
        return response;
      }
      // 非 2xx：非末位候选时继续尝试下一个
      lastResponse = response;
      if (index < order.length - 1) {
        continue;
      }
      return response;
    } catch (error) {
      if (isAborted(init?.signal)) {
        throw error;
      }
      // 主域网络层失败：开启熔断
      if (target === url) {
        preferMirrorForAWhile();
      }
      lastError = error;
      if (index === order.length - 1 && lastResponse === null) {
        throw error;
      }
    }
  }
  if (lastResponse) {
    return lastResponse;
  }
  throw lastError;
}
