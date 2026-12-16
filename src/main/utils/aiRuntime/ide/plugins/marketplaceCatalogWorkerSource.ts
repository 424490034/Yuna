/**
 * marketplaceCatalogWorkerSource — 市场清单解析 worker 的自包含源码字符串。
 *
 * 说明：
 *   - worker 在独立线程读取清单文件并完成 JSON.parse，避免大清单阻塞主进程事件循环；
 *   - 以字符串 eval 方式启动，无需额外打包入口；
 *   - 读取或解析失败时回报错误，由调用方回落主线程读取兜底。
 */

/** worker 源码 */
export const marketplaceCatalogWorkerSource = `
'use strict';
const { parentPort } = require('node:worker_threads');
const fs = require('node:fs');

// 处理单条清单解析消息
parentPort.on('message', function (message) {
  if (!message || typeof message !== 'object' || typeof message.id !== 'string') return;
  try {
    const raw = fs.readFileSync(message.manifestPath, 'utf8').replace(/^\\uFEFF/, '');
    const parsed = JSON.parse(raw);
    parentPort.postMessage({ id: message.id, ok: true, value: parsed });
  } catch (error) {
    const text = error && error.message ? String(error.message) : String(error);
    parentPort.postMessage({ id: message.id, ok: false, error: text });
  }
});
`;
