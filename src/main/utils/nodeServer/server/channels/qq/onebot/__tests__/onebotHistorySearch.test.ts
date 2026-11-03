/**
 * @jest-environment node
 */
// info OneBot 历史检索测试：关键词命中 / 大小写 / 会话过滤 / 天数 / 条数 / 片段截断

jest.mock('electron', () => ({
  app: { getPath: () => 'C:/tmp/onebot-history-unused' },
}));

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { appendHistoryEntry } from '../onebotHistoryStore';
import {
  formatHistorySearchReply,
  parseHistoryFindKeyword,
  searchHistory,
} from '../onebotHistorySearch';

// info 一天毫秒数
const DAY_MS = 24 * 60 * 60 * 1000;

// info 每个用例独立的临时根目录
let rootDir = '';

beforeEach(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onebot-history-search-'));
});

afterEach(() => {
  fs.rmSync(rootDir, { recursive: true, force: true });
});

// info 写入一条归档记录
async function seed(params: {
  ts: number;
  text: string;
  chatId?: string;
  senderName?: string;
}): Promise<void> {
  await appendHistoryEntry({
    accountId: 'acc-1',
    rootDir,
    entry: {
      ts: params.ts,
      chatId: params.chatId ?? 'private:1',
      userId: '1',
      senderName: params.senderName ?? 'Alice',
      messageId: String(params.ts),
      text: params.text,
    },
  });
}

describe('searchHistory', () => {
  it('关键词不区分大小写命中并返回摘要字段', async () => {
    const ts = Date.now() - 1000;
    await seed({ ts, text: '今天聊到了 Hello World' });
    const hits = await searchHistory({ accountId: 'acc-1', keyword: 'hello world', rootDir });
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ ts, chatId: 'private:1', senderName: 'Alice' });
    expect(hits[0].text).toContain('Hello World');
  });

  it('按 chatId 过滤', async () => {
    const ts = Date.now() - 1000;
    await seed({ ts, text: '目标 关键词', chatId: 'group:1' });
    await seed({ ts: ts + 1, text: '目标 关键词', chatId: 'group:2' });
    const hits = await searchHistory({
      accountId: 'acc-1',
      chatId: 'group:1',
      keyword: '关键词',
      rootDir,
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].chatId).toBe('group:1');
  });

  it('超出天数范围的记录不返回', async () => {
    await seed({ ts: Date.now() - 10 * DAY_MS, text: '旧 关键词' });
    const hits = await searchHistory({ accountId: 'acc-1', keyword: '关键词', days: 7, rootDir });
    expect(hits).toHaveLength(0);
  });

  it('按时间倒序返回并遵守 limit', async () => {
    const now = Date.now();
    await seed({ ts: now - 3000, text: '关键词 最早' });
    await seed({ ts: now - 2000, text: '关键词 中间' });
    await seed({ ts: now - 1000, text: '关键词 最新' });
    const hits = await searchHistory({ accountId: 'acc-1', keyword: '关键词', limit: 2, rootDir });
    expect(hits).toHaveLength(2);
    expect(hits[0].text).toContain('最新');
    expect(hits[1].text).toContain('中间');
  });

  it('命中片段截断到 80 字并包含关键词', async () => {
    const text = `${'前'.repeat(100)}关键词${'后'.repeat(100)}`;
    await seed({ ts: Date.now() - 1000, text });
    const hits = await searchHistory({ accountId: 'acc-1', keyword: '关键词', rootDir });
    expect(hits).toHaveLength(1);
    expect(hits[0].text).toContain('关键词');
    expect(hits[0].text.replace(/…/g, '').length).toBeLessThanOrEqual(80);
  });

  it('空关键词返回空数组', async () => {
    await seed({ ts: Date.now() - 1000, text: '内容' });
    await expect(searchHistory({ accountId: 'acc-1', keyword: '   ', rootDir })).resolves.toEqual([]);
  });
});

describe('parseHistoryFindKeyword', () => {
  it('识别 /找 命令并取出关键词', () => {
    expect(parseHistoryFindKeyword('/找 关键词')).toBe('关键词');
    expect(parseHistoryFindKeyword('  /找   多个 词  ')).toBe('多个 词');
  });

  it('非命令或无关键词返回 null', () => {
    expect(parseHistoryFindKeyword('找 关键词')).toBeNull();
    expect(parseHistoryFindKeyword('/找')).toBeNull();
    expect(parseHistoryFindKeyword('普通消息')).toBeNull();
  });
});

describe('formatHistorySearchReply', () => {
  it('开关关闭时提示未开启', () => {
    expect(formatHistorySearchReply({ enabled: false, hits: [] })).toBe('历史检索未开启');
  });

  it('开启无命中时提示为空', () => {
    expect(formatHistorySearchReply({ enabled: true, hits: [] })).toBe('没有找到相关记录。');
  });

  it('开启有命中时输出条数与摘要', () => {
    const text = formatHistorySearchReply({
      enabled: true,
      hits: [{ ts: new Date(2026, 0, 2, 9, 30).getTime(), chatId: 'c', senderName: 'Alice', text: '片段' }],
    });
    expect(text).toContain('找到 1 条相关记录');
    expect(text).toContain('Alice');
    expect(text).toContain('片段');
  });
});
