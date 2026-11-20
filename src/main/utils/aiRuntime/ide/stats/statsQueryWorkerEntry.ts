/**
 * statsQueryWorkerEntry — 统计重活 worker 入口（独立线程）。
 *
 * 一次启动只处理一次消耗统计构建；主线程在超时/停止时直接终止线程，
 * 因此这里不持有跨请求状态，避免旧任务污染新查询。
 */

import { parentPort, workerData } from 'node:worker_threads';

import { ensureProviderModelCatalogHydrated } from '../../../aiHelper/ai/provider/providerModelCatalogStore';
import { buildCostDashboard } from './costDashboardCore';
import { registerDiscoveredPricing } from './discoveredPricingRegistry';
import type { StatsQueryWorkerData, StatsQueryWorkerMessage } from './statsQueryProtocol';

/** worker 端口（非 worker 线程时为 null） */
const port = parentPort;

if (!port) {
  throw new Error('statsQueryWorkerEntry 必须在 worker_threads 中运行');
}

/**
 * 执行一次构建并回传结果。
 * @param data worker 启动数据
 */
function handle(data: StatsQueryWorkerData): void {
  try {
    // info 先完成本线程目录水合，再用主进程快照覆盖，避免线程内空目录影响计价
    try {
      ensureProviderModelCatalogHydrated();
    } catch {
      /* 线程内存储不可用时仅用内置目录与主进程快照 */
    }
    for (const entry of data.discoveredPricing) {
      registerDiscoveredPricing(entry.modelId, entry.pricing);
    }
    const message: StatsQueryWorkerMessage = {
      ok: true,
      result: buildCostDashboard(data.input),
    };
    port?.postMessage(message);
  } catch (error) {
    const message: StatsQueryWorkerMessage = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    port?.postMessage(message);
  }
}

handle(workerData as StatsQueryWorkerData);
