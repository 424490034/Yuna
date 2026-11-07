/**
 * zhihuHot — 知乎热榜速览适配器
 *
 * 仅消费免登录热榜结构化字段（标题/摘要/热度），不读取正文；
 * 接口失效时返回失败结果，由调度层降级该源。
 */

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

/** 知乎热榜端点 */
const ZHIHU_HOT_URL = 'https://api.zhihu.com/topstory/hot-list';

/** 单条热度描述 */
function buildHeat(row: Record<string, unknown>, target: Record<string, unknown>): string {
  const detail = readStr(row.detail_text);
  if (detail) {
    return detail;
  }
  const answers = readNumber(target.answer_count);
  const followers = readNumber(target.follower_count);
  const parts: string[] = [];
  if (answers > 0) {
    parts.push(`${answers} 回答`);
  }
  if (followers > 0) {
    parts.push(`${followers} 关注`);
  }
  return parts.join(' · ');
}

/** 读取问题 id（card_id/url 精确保留，兼容 target.id 数字形态） */
function resolveQuestionId(
  row: Record<string, unknown>,
  target: Record<string, unknown>,
): string {
  const cardId = readStr(row.card_id);
  if (/^Q_\d+$/.test(cardId)) {
    return cardId.slice(2);
  }
  const targetUrl = readStr(target.url);
  const urlMatched = targetUrl.match(/\/questions\/(\d+)/);
  if (urlMatched) {
    return urlMatched[1];
  }
  const rawId = target.id;
  if (typeof rawId === 'string') {
    return rawId.trim();
  }
  if (typeof rawId === 'number' && Number.isFinite(rawId)) {
    return String(rawId);
  }
  return '';
}

/** 映射单条热榜数据 */
function mapItem(raw: unknown): HotListItem | null {
  const row = asRecord(raw);
  const target = asRecord(row?.target);
  if (!row || !target) {
    return null;
  }
  const title = stripHtmlTags(readStr(target.title));
  const id = resolveQuestionId(row, target);
  if (!title || !id) {
    return null;
  }
  return {
    title,
    url: `https://www.zhihu.com/question/${id}`,
    excerpt: stripHtmlTags(readStr(target.excerpt)),
    heat: buildHeat(row, target),
  };
}

/** 拉取知乎热榜 */
export async function fetchZhihuHot(options: {
  limit?: number;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
} = {}): Promise<SiteFetchResult> {
  const limit = clampLimit(options.limit);
  try {
    const data = await fetchJsonWithTimeout(
      `${ZHIHU_HOT_URL}?limit=${Math.min(limit * 2, 20)}`,
      { headers: { 'user-agent': HOT_LIST_USER_AGENT, accept: 'application/json' } },
      { ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}), ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}) },
    );
    const rows = asArray(asRecord(data)?.data);
    const items = rows
      .map((row) => mapItem(row))
      .filter((item): item is HotListItem => item !== null)
      .slice(0, limit);
    return { site: 'zhihu-hot', ok: true, items };
  } catch (error) {
    return {
      site: 'zhihu-hot',
      ok: false,
      items: [],
      error: errorMessage(error),
    };
  }
}
