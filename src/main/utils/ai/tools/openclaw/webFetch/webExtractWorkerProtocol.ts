/**
 * web 正文提取 worker 协议：主线程与提取线程共享的消息形状与阈值常量
 *
 * 设计：
 * - 大页面（默认 200k 字符以上）才切到独立线程，避免小页面承受线程启动开销；
 * - worker 只做纯本地提取并按选择器切片，主线程负责远端提取器与最终包裹缓存；
 * - worker 入口缺失/线程失败时由客户端同进程回退，保证功能可用。
 */
import type { WebExtractTaskRequest, WebExtractTaskResult } from './webExtractTask';

// worker 入口产物文件名（与主进程 bundle 同目录）
export const WEB_EXTRACT_WORKER_ENTRY_FILE = 'webExtractWorkerEntry.js';

// 触发 worker 提取的最小 HTML 字符数（低于阈值同进程提取更快）
export const WEB_EXTRACT_WORKER_THRESHOLD_CHARS = 200_000;

// worker 启动数据
export interface WebExtractWorkerData {
  // 提取任务入参
  request: WebExtractTaskRequest;
}

// worker 回传消息
export type WebExtractWorkerMessage =
  | {
      ok: true;
      // 提取结果
      result: WebExtractTaskResult;
    }
  | {
      ok: false;
      // 失败原因
      error: string;
    };
