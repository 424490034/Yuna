/**
 * siteHandlers — 热榜站点适配器聚合
 *
 * 按站点 id 分发拉取任务；单站失败不影响其余站点（Promise.allSettled 语义）。
 */

import type { SchedulerSiteId, SiteFetchResult } from '../schedulerTypes';
import { fetchBilibiliHot } from './bilibiliHot';
import { fetchZhihuHot } from './zhihuHot';
import type { FetchLike } from './hotListFetch';

export { fetchBilibiliHot } from './bilibiliHot';
export { fetchZhihuHot } from './zhihuHot';
export {
  HOT_LIST_DEFAULT_LIMIT,
  HOT_LIST_TIMEOUT_MS,
  stripHtmlTags,
  type FetchLike,
} from './hotListFetch';

/** 站点拉取选项 */
export interface FetchSitesOptions {
  /** 单站条数 */
  limit?: number;
  /** 注入 fetch（单测） */
  fetchImpl?: FetchLike;
  /** 超时毫秒 */
  timeoutMs?: number;
}

/** 按站点 id 拉取单个站点 */
async function fetchOne(
  site: SchedulerSiteId,
  options: FetchSitesOptions,
): Promise<SiteFetchResult> {
  if (site === 'zhihu-hot') {
    return fetchZhihuHot(options);
  }
  if (site === 'bilibili-hot') {
    return fetchBilibiliHot(options);
  }
  return { site, ok: false, items: [], error: '未知站点' };
}

/** 并行拉取多个站点（去重，单站失败隔离） */
export async function fetchSites(
  sites: readonly SchedulerSiteId[],
  options: FetchSitesOptions = {},
): Promise<SiteFetchResult[]> {
  const unique = [...new Set(sites)];
  const settled = await Promise.allSettled(
    unique.map((site) => fetchOne(site, options)),
  );
  return settled.map((result, index) =>
    result.status === 'fulfilled'
      ? result.value
      : {
          site: unique[index],
          ok: false,
          items: [],
          error: result.reason instanceof Error ? result.reason.message : '拉取失败',
        },
  );
}
