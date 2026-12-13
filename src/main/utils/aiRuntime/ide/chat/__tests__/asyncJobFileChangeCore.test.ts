/** asyncJobFileChangeCore 测试：按时间窗与代理归属汇总文件变更。 */

import type { JournalRecord } from '../commit/changeJournalCore';
import { summarizeJobFileChanges } from '../asyncJobFileChangeCore';

/**
 * 构造一次文件写入记录。
 * @param at 写入时刻
 * @param path 文件路径
 * @param agent 归属代理
 */
function change(at: number, path: string, agent = 'main'): JournalRecord {
  return { type: 'change', at, agent, tool: 'edit', path };
}

describe('summarizeJobFileChanges', () => {
  it('只统计窗口内的写入并按最后写入倒序去重', () => {
    const records = [
      change(100, '/w/a.ts'),
      change(150, '/w/b.ts', 'ta-1'),
      change(200, '/w/a.ts'),
      change(900, '/w/c.ts'),
    ];
    const summary = summarizeJobFileChanges(records, { start: 120, end: 300 });
    expect(summary).toEqual({ count: 2, files: ['/w/a.ts', '/w/b.ts'] });
  });

  it('按代理归属过滤', () => {
    const records = [change(100, '/w/a.ts', 'main'), change(120, '/w/b.ts', 'ta-1')];
    const summary = summarizeJobFileChanges(records, {
      start: 0,
      end: 500,
      agent: 'ta-1',
    });
    expect(summary).toEqual({ count: 1, files: ['/w/b.ts'] });
  });

  it('只列出摘要文件上限但计数完整', () => {
    const records = Array.from({ length: 12 }, (_, index) =>
      change(100 + index, `/w/f${index}.ts`),
    );
    const summary = summarizeJobFileChanges(records, { start: 0, end: 500 });
    expect(summary?.count).toBe(12);
    expect(summary?.files).toHaveLength(8);
  });

  it('无匹配变更时返回 undefined', () => {
    expect(summarizeJobFileChanges([], { start: 0, end: 10 })).toBeUndefined();
    expect(
      summarizeJobFileChanges([change(100, '/w/a.ts')], { start: 0, end: 50 }),
    ).toBeUndefined();
  });
});
