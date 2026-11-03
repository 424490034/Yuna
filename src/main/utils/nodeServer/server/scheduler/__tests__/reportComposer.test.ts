/**
 * reportComposer 单测：提示词结构、失败站点降级、推送截断与通知文案。
 */

import {
  buildNotificationBody,
  buildPushText,
  buildSchedulerPrompt,
  formatRunTime,
} from '../reportComposer';
import type { SchedulerTask, SiteFetchResult } from '../schedulerTypes';

/** 构造任务 */
function makeTask(): SchedulerTask {
  return {
    id: 'sch.demo',
    name: '刷站日报',
    enabled: true,
    times: ['10:00'],
    sites: ['zhihu-hot', 'bilibili-hot'],
    pushTarget: null,
    threadId: null,
    lastRunAt: null,
    lastDayKey: null,
    lastDayCount: 0,
    lastStatus: null,
    lastError: null,
    lastResultText: null,
    recentRuns: [],
    createdAt: 0,
    updatedAt: 0,
  };
}

/** 构造站点结果 */
function makeResult(patch: Partial<SiteFetchResult>): SiteFetchResult {
  return { site: 'zhihu-hot', ok: true, items: [], ...patch };
}

describe('buildSchedulerPrompt', () => {
  it('包含任务名、站点数据与固定结构要求', () => {
    const prompt = buildSchedulerPrompt({
      task: makeTask(),
      now: new Date(2026, 10, 3, 10, 0).getTime(),
      results: [
        makeResult({
          items: [
            {
              title: '问题一',
              url: 'https://www.zhihu.com/question/1',
              excerpt: '摘要一',
              heat: '100 万热度',
            },
          ],
        }),
      ],
    });
    expect(prompt).toContain('刷站日报');
    expect(prompt).toContain('2026年11月3日 10:00');
    expect(prompt).toContain('知乎热榜');
    expect(prompt).toContain('1. 问题一');
    expect(prompt).toContain('## 今日看点');
    expect(prompt).toContain('## 一句话总结');
    expect(prompt).toContain('不要调用任何工具');
  });

  it('失败站点如实标注且不影响其他站点', () => {
    const prompt = buildSchedulerPrompt({
      task: makeTask(),
      now: 0,
      results: [
        makeResult({ site: 'zhihu-hot', ok: false, error: 'HTTP 403' }),
        makeResult({
          site: 'bilibili-hot',
          items: [
            {
              title: '视频一',
              url: 'https://www.bilibili.com/video/BV1',
              excerpt: '',
              heat: '播放 1.0万',
            },
          ],
        }),
      ],
    });
    expect(prompt).toContain('本次未获取到数据（HTTP 403）');
    expect(prompt).toContain('B站排行榜');
    expect(prompt).toContain('视频一');
  });

  it('单站条数限制为 6 条', () => {
    const items = Array.from({ length: 10 }, (_, index) => ({
      title: `条目${index}`,
      url: `https://example.com/${index}`,
      excerpt: '',
      heat: '',
    }));
    const prompt = buildSchedulerPrompt({
      task: makeTask(),
      now: 0,
      results: [makeResult({ items })],
    });
    expect(prompt).toContain('6. 条目5');
    expect(prompt).not.toContain('7. 条目6');
  });
});

describe('buildPushText', () => {
  it('未超长时原样返回', () => {
    expect(buildPushText({ taskName: '日报', text: ' 正文 ' })).toBe('正文');
  });

  it('超长时截断并追加线程提示', () => {
    const text = buildPushText({
      taskName: '日报',
      text: 'x'.repeat(3000),
      maxChars: 200,
    });
    expect(text).toContain('完整日报见 Yuna 线程');
    expect(text).toContain('日报');
    expect(text.length).toBeLessThanOrEqual(200);
  });
});

describe('buildNotificationBody', () => {
  it('成功时取正文摘要', () => {
    expect(
      buildNotificationBody({ status: 'completed', text: '第一行\n第二行' }),
    ).toBe('第一行 第二行');
  });

  it('成功但无正文时给出兜底文案', () => {
    expect(buildNotificationBody({ status: 'completed', text: '  ' })).toContain(
      '日报已生成',
    );
  });

  it('失败时带错误摘要', () => {
    expect(
      buildNotificationBody({ status: 'failed', text: '', error: '网络错误' }),
    ).toBe('日报生成失败：网络错误');
  });
});

describe('formatRunTime', () => {
  it('输出本地中文时间', () => {
    expect(formatRunTime(new Date(2026, 0, 9, 8, 5).getTime())).toBe(
      '2026年1月9日 08:05',
    );
  });
});
