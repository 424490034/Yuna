/**
 * bilibiliHot — B 站排行榜速览适配器
 *
 * 仅消费免登录排行榜字段（标题/UP/播放量/简介）；
 * 排行榜接口对 Referer 与设备态敏感：裸头 → 站点头 → buvid3 兜底逐级重试。
 */

import { randomUUID } from 'node:crypto';
import type { HotListItem, SiteFetchResult } from '../schedulerTypes';
import {
  HOT_LIST_USER_AGENT,
  asArray,
  asRecord,
  clampLimit,
  errorMessage,
  fetchJsonWithTimeout,
  readNumber,
  readStr,
  stripHtmlTags,
  type FetchLike,
} from './hotListFetch';

/** B 站排行榜端点 */
const BILI_RANK_URL =
  'https://api.bilibili.com/x/web-interface/ranking/v2?rid=0&type=all';

/** B 站站点请求头 */
const BILI_HEADERS: Record<string, string> = {
  referer: 'https://www.bilibili.com/',
  origin: 'https://www.bilibili.com',
};

/** B 站风控兜底请求头（无 cookie 时接口可能返回 -352） */
const BILI_COOKIE_HEADERS: Record<string, string> = {
  ...BILI_HEADERS,
  cookie: `buvid3=${randomUUID().toUpperCase()}infoc`,
};

/** 播放量人类可读格式 */
function formatCount(value: number): string {
  if (value >= 100_000_000) {
    return `${(value / 100_000_000).toFixed(1)}亿`;
  }
  if (value >= 10_000) {
    return `${(value / 10_000).toFixed(1)}万`;
  }
  return String(value);
}

/** 映射单条排行榜数据 */
function mapItem(raw: unknown): HotListItem | null {
  const row = asRecord(raw);
  if (!row) {
    return null;
  }
  const bvid = readStr(row.bvid);
  const title = stripHtmlTags(readStr(row.title));
  if (!bvid || !title) {
    return null;
  }
  const owner = asRecord(row.owner);
  const stat = asRecord(row.stat);
  const author = readStr(owner?.name);
  const view = readNumber(stat?.view);
  const heatParts: string[] = [];
  if (author) {
    heatParts.push(`UP ${author}`);
  }
  heatParts.push(`播放 ${formatCount(view)}`);
  const tag = readStr(row.tname);
  if (tag) {
    heatParts.push(tag);
  }
  return {
    title,
    url: `https://www.bilibili.com/video/${bvid}`,
    excerpt: stripHtmlTags(readStr(row.desc)),
    heat: heatParts.join(' · '),
  };
}

/** 拉取排行榜原始数据（裸头优先，失败带站点头重试） */
async function fetchRanking(
  fetchImpl: FetchLike | undefined,
  timeoutMs: number | undefined,
): Promise<unknown> {
  const attempts = [{}, BILI_HEADERS, BILI_COOKIE_HEADERS];
  let lastError: unknown = new Error('B站接口无可用响应');
  for (const extra of attempts) {
    try {
      const data = await fetchJsonWithTimeout(
        BILI_RANK_URL,
        {
          headers: {
            'user-agent': HOT_LIST_USER_AGENT,
            accept: 'application/json',
            ...extra,
          },
        },
        { ...(fetchImpl ? { fetchImpl } : {}), ...(timeoutMs ? { timeoutMs } : {}) },
      );
      const code = readNumber(asRecord(data)?.code);
      if (code === 0) {
        return data;
      }
      lastError = new Error(`B站接口返回 code=${code}`);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** 拉取 B 站排行榜 */
export async function fetchBilibiliHot(options: {
  limit?: number;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
} = {}): Promise<SiteFetchResult> {
  const limit = clampLimit(options.limit);
  try {
    const data = await fetchRanking(options.fetchImpl, options.timeoutMs);
    const payload = asRecord(asRecord(data)?.data);
    const rows = asArray(payload?.list);
    const items = rows
      .map((row) => mapItem(row))
      .filter((item): item is HotListItem => item !== null)
      .slice(0, limit);
    return { site: 'bilibili-hot', ok: true, items };
  } catch (error) {
    return {
      site: 'bilibili-hot',
      ok: false,
      items: [],
      error: errorMessage(error),
    };
  }
}
