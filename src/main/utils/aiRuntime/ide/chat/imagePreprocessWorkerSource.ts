/**
 * imagePreprocessWorkerSource — 图片预处理 worker 的 eval 源码。
 *
 * 口径：
 * - 与主进程共用同一份 `preprocessImageBuffer` 算法（函数序列化进源码），避免双端口径漂移；
 * - worker 通过 createRequire 从应用根解析 sharp，兼容开发态与打包态；
 * - 仅承接内存字节往返，不落盘、不访问 electron，便于单测与回收。
 */

import { preprocessImageBuffer } from './imagePreprocessCore';

/**
 * 构造 worker 源码字符串。
 * @returns 可直接交给 `new Worker(source, { eval: true })` 的源码
 */
export function buildImagePreprocessWorkerSource(): string {
  return `
const { parentPort, workerData } = require('node:worker_threads');

// info esbuild keepNames 垫片：函数序列化产物可能含 __name 调用
if (typeof globalThis.__name !== 'function') {
  globalThis.__name = (fn) => fn;
}

const { createRequire } = require('node:module');
const projectRequire = createRequire((workerData && workerData.appPath ? workerData.appPath : process.cwd()) + '/');
const sharp = projectRequire('sharp');

const preprocessImageBuffer = ${preprocessImageBuffer.toString()};

parentPort.on('message', async (message) => {
  if (!message || typeof message !== 'object') return;
  if (message.type !== 'preprocess') return;
  try {
    const raw = Buffer.from(message.raw);
    const result = await preprocessImageBuffer(sharp, raw, message.targetBytes);
    const payload = result.ok
      ? { ...result, buffer: new Uint8Array(result.buffer) }
      : result;
    parentPort.postMessage({ id: message.id, ok: true, result: payload });
  } catch (error) {
    parentPort.postMessage({
      id: message.id,
      ok: false,
      error: error && error.message ? error.message : String(error),
    });
  }
});
`;
}

/** 进程级复用的 worker 源码（模块加载期只构建一次） */
export const imagePreprocessWorkerSource = buildImagePreprocessWorkerSource();
