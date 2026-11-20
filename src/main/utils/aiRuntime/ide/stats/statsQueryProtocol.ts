/**
 * statsQueryProtocol — 统计查询 worker 的线程间协议（仅类型与文件名常量）。
 */

import type { DiscoveredModelPricing } from '../../../aiHelper/ai/provider/discoveredModelMetadataCore';
import type { CostDashboardInput, CostDashboardResult } from './costDashboardTypes';

/** worker 入口产物文件名（与主进程 bundle 同目录） */
export const STATS_QUERY_WORKER_ENTRY_FILE = 'statsQueryWorkerEntry.js';

/** 发现单价快照项 */
export interface StatsQueryDiscoveredPricing {
  /** 模型 id */
  modelId: string;
  /** 每百万 token 单价 */
  pricing: DiscoveredModelPricing;
}

/** worker 启动数据 */
export interface StatsQueryWorkerData {
  /** 消耗统计输入（结构化克隆安全） */
  input: CostDashboardInput;
  /** 主进程发现单价快照（worker 内先水合再覆盖，保证计价一致） */
  discoveredPricing: StatsQueryDiscoveredPricing[];
}

/** worker 回传消息 */
export type StatsQueryWorkerMessage =
  | { ok: true; result: CostDashboardResult }
  | { ok: false; error: string };
