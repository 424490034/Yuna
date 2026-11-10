/**
 * bilibiliHot 单测：裸头优先、失败重试、字段映射与失败降级。
 */

import { fetchBilibiliHot } from '../bilibiliHot';
import type { FetchLike } from '../hotListFetch';

/** 构造 JSON 响应（测试环境无全局 Response，使用最小实现） */
function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

/** 排行榜单条数据 */
const RANK_ROW = {
  bvid: 'BV1xx411c7mD',
  title: '<em>标题</em>',
  desc: '简介',
  tname: '动画',
  owner: { name: 'UP主' },
  stat: { view: 123456 },
};

describe('fetchBilibiliHot', () => {
  it('首次 code 异常时带站点头重试成功', async () => {
    let attempts = 0;
    const fetchImpl: FetchLike = async () => {
      attempts += 1;
      if (attempts === 1) {
        return jsonResponse({ code: -352, message: '风控' });
      }
      return jsonResponse({ code: 0, data: { list: [RANK_ROW] } });
    };
    const result = await fetchBilibiliHot({ limit: 5, fetchImpl });
    expect(attempts).toBe(2);
    expect(result.ok).toBe(true);
    expect(result.items[0]).toEqual({
      title: '标题',
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      excerpt: '简介',
      heat: 'UP UP主 · 播放 12.3万 · 动画',
    });
  });

  it('风控持续时第三次携带 buvid3 兜底成功', async () => {
    let attempts = 0;
    const cookies: string[] = [];
    const fetchImpl: FetchLike = async (_input, init) => {
      attempts += 1;
      const headers = init?.headers as Record<string, string> | undefined;
      cookies.push(headers?.cookie ?? '');
      if (attempts < 3) {
        return jsonResponse({ code: -352, message: '风控' });
      }
      return jsonResponse({ code: 0, data: { list: [RANK_ROW] } });
    };
    const result = await fetchBilibiliHot({ limit: 1, fetchImpl });
    expect(attempts).toBe(3);
    expect(cookies[2]).toContain('buvid3=');
    expect(result.ok).toBe(true);
  });

  it('三次尝试均失败返回失败结果', async () => {
    const fetchImpl: FetchLike = async () => jsonResponse({ code: -352 });
    const result = await fetchBilibiliHot({ fetchImpl });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('-352');
  });

  it('网络异常返回失败结果', async () => {
    const fetchImpl: FetchLike = async () => {
      throw new Error('ECONNRESET');
    };
    const result = await fetchBilibiliHot({ fetchImpl });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('ECONNRESET');
  });

  it('缺 bvid 的条目被过滤并限制条数', async () => {
    const fetchImpl: FetchLike = async () =>
      jsonResponse({
        code: 0,
        data: {
          list: [
            { title: '无 bvid' },
            RANK_ROW,
            { bvid: 'BV2', title: '第二条' },
          ],
        },
      });
    const result = await fetchBilibiliHot({ limit: 1, fetchImpl });
    expect(result.items).toHaveLength(1);
    expect(result.items[0].title).toBe('标题');
  });
});
