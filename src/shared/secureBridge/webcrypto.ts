// Web Crypto 访问封装，保证浏览器与扩展环境复用同一套实现

/** 获取 SubtleCrypto 实例，不可用时直接失败 */
export function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto is unavailable');
  }
  return subtle;
}

/** 复制为独立 ArrayBuffer，避免共享缓冲区类型歧义 */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return copy.buffer;
}
