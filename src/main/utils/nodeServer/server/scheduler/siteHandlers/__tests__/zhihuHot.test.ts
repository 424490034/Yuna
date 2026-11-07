/**
 * zhihuHot 单测：正常映射、HTTP 失败降级、字段缺失过滤。
 */

import { fetchZhihuHot } from '../zhihuHot';
import type { FetchLike } from '../hotListFetch';

/** 构造 JSON 响应（测试环境无全局 Response，使用最小实现） */
function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

describe('fetchZhihuHot', () => {
  it('正常返回热榜条目', async () => {
    const fetchImpl: FetchLike = async () =>
      jsonResponse({
        data: [
          {
            detail_text: '热度 1234 万',
            target: {
              id: '1001',
              title: '<b>问题一</b>',
              excerpt: '摘要一',
              answer_count: 12,
              follower_count: 34,
            },
          },
          {
            target: {
              id: '1002',
              title: '问题二',
              answer_count: 12,
              follower_count: 34,
            },
          },
        ],
      });
    const result = await fetchZhihuHot({ limit: 2, fetchImpl });
    expect(result.ok).toBe(true);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toEqual({
      title: '问题一',
      url: 'https://www.zhihu.com/question/1001',
      excerpt: '摘要一',
      heat: '热度 1234 万',
    });
    expect(result.items[1].heat).toBe('12 回答 · 34 关注');
  });

  it('HTTP 非 2xx 返回失败结果', async () => {
    const fetchImpl: FetchLike = async () => jsonResponse({}, 403);
    const result = await fetchZhihuHot({ fetchImpl });
    expect(result.ok).toBe(false);
    expect(result.items).toEqual([]);
    expect(result.error).toContain('403');
  });

  it('请求抛错时降级为空列表', async () => {
    const fetchImpl: FetchLike = async () => {
      throw new Error('timeout');
    };
    const result = await fetchZhihuHot({ fetchImpl });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('timeout');
  });

  it('缺标题或 id 的条目被过滤', async () => {
    const fetchImpl: FetchLike = async () =>
      jsonResponse({
        data: [
          { target: { id: '1' } },
          { target: { title: '无 id' } },
          { target: { id: '2', title: '有效' } },
        ],
      });
    const result = await fetchZhihuHot({ fetchImpl });
    expect(result.items).toHaveLength(1);
    expect(result.items[0].title).toBe('有效');
  });

  it('真实数据使用 card_id 且 target.id 为数字时仍能映射', async () => {
    const fetchImpl: FetchLike = async () =>
      jsonResponse({
        data: [
          {
            card_id: 'Q_2101831171671904273',
            target: {
              id: 2101831171671904300,
              title: '数字 id 问题',
              url: 'https://api.zhihu.com/questions/2101831171671904273',
            },
          },
        ],
      });
    const result = await fetchZhihuHot({ fetchImpl });
    expect(result.items).toHaveLength(1);
    expect(result.items[0].url).toBe(
      'https://www.zhihu.com/question/2101831171671904273',
    );
  });
});
