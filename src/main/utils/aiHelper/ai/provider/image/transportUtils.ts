// info 共享的 transport / image-model 适配工具
// info 提供 AbortError 合成、HTTP 状态判定、abort-aware sleep、Uint8 → base64 编码

import type { ImageModelV3File } from '@ai-sdk/provider';

import { parseDataUrl } from '../../../../aiRuntime/gateway/adapters/utils/dataUrl';

// info 合成标准 AbortError 形态（error.name === 'AbortError'）
export function createAbortError(message: string): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

// info 判定 HTTP 状态是否应立即终止轮询
// info 4xx 客户端错误（不含 429）不可恢复，立即终止；5xx 与 429 为暂时性，应继续轮询
export function isTerminalHttpStatus(status: number): boolean {
  return status >= 400 && status < 500 && status !== 429;
}

// info abort-aware sleep，异步轮询 transport 在两次尝试间使用
export function waitWithSignal(
  delayMs: number,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError('Task polling aborted'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(createAbortError('Task polling aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// info Uint8Array → base64 字符串
export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// info 将 AI SDK ImageModelV3File 归一化为 data:/https?: URL（vendor 接受的 body 格式）
// info - type:'url' → 原样透传
// info - data:string 已是 data URL → 原样
// info - data:string 视为原始 base64 → 用 mediaType 包装
// info - data:Uint8Array → 编码为 base64 并包装
export function fileToDataUrl(file: ImageModelV3File): string {
  if (file.type === 'url') return file.url;
  if (typeof file.data === 'string') {
    const parsed = parseDataUrl(file.data);
    return parsed
      ? file.data
      : `data:${file.mediaType || 'image/png'};base64,${file.data}`;
  }
  return `data:${file.mediaType || 'image/png'};base64,${uint8ToBase64(
    file.data,
  )}`;
}
