/**
 * judgeCacheWorkerSource — find 判官答案缓存 worker 的自包含源码字符串
 *
 * 说明：
 * - worker 内自行完成请求规范化、指纹与 TTL/FIFO 缓存，主线程仅收发消息；
 * - 逻辑与 judgeCacheWorkerCore 保持同口径（键排序序列化 + FNV 指纹）；
 * - 以字符串 eval 方式启动，避免打包期额外的 worker 入口装配。
 */

/** 存活时长（30 分钟，与主线程核心一致） */
const WORKER_TTL_MS = 30 * 60 * 1000;

/** 容量上限（与主线程核心一致） */
const WORKER_MAX_ENTRIES = 200;

/** worker 源码 */
export const judgeCacheWorkerSource = `
'use strict';
const { parentPort } = require('node:worker_threads');
const entries = new Map();
const TTL_MS = ${WORKER_TTL_MS};
const MAX_ENTRIES = ${WORKER_MAX_ENTRIES};

// 键排序规范化序列化：对象键排序、数组保序
function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) === undefined ? 'null' : JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(stableStringify).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  return '{' + keys.map(function (key) {
    return JSON.stringify(key) + ':' + stableStringify(value[key]);
  }).join(',') + '}';
}

// FNV-1a 32 位 + 长度前缀（与主线程核心同口径）
function fingerprint(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return text.length + ':' + (hash >>> 0).toString(16);
}

// 由模型与请求构建缓存键
function cacheKey(modelId, request) {
  return fingerprint('find\\u0000' + modelId + '\\u0000' + stableStringify(request));
}

// 读取缓存：过期即删
function read(key, at) {
  const entry = entries.get(key);
  if (entry === undefined) return undefined;
  if (at - entry.storedAt >= TTL_MS) {
    entries.delete(key);
    return undefined;
  }
  return entry.value;
}

// 写入缓存：超限先淘汰最早
function write(key, value, at) {
  if (entries.size >= MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  entries.set(key, { value: value, storedAt: at });
}

// 处理单条缓存消息
function handle(message) {
  if (!message || typeof message.id !== 'string' || !message.op) return;
  const id = message.id;
  const op = message.op;
  try {
    const key = cacheKey(op.modelId, op.request);
    if (op.kind === 'get') {
      parentPort.postMessage({ id: id, ok: true, result: read(key, Date.now()) });
      return;
    }
    if (op.kind === 'set') {
      write(key, op.value, Date.now());
      parentPort.postMessage({ id: id, ok: true, result: null });
      return;
    }
    parentPort.postMessage({ id: id, ok: false, error: 'unknown cache op' });
  } catch (error) {
    parentPort.postMessage({ id: id, ok: false, error: String(error) });
  }
}

parentPort.on('message', handle);
`;
