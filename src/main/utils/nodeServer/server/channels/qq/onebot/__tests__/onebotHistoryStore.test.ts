/**
 * @jest-environment node
 */
// info OneBot 历史归档存储测试：真实临时目录验证追加 / 滚动 / 过期清理

jest.mock('electron', () => ({
  app: { getPath: () => 'C:/tmp/onebot-history-unused' },
}));

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  appendHistoryEntry,
  findByMessageId,
  formatHistoryDay,
  historyDirOf,
  pruneExpired,
} from '../onebotHistoryStore';

// info 一天毫秒数
const DAY_MS = 24 * 60 * 60 * 1000;

// info 每个用例独立的临时根目录
let rootDir = '';

beforeEach(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onebot-history-'));
});

afterEach(() => {
  fs.rmSync(rootDir, { recursive: true, force: true });
});

// info 读取归档文件全部行
function readLines(file: string): string[] {
  return fs
    .readFileSync(file, 'utf-8')
    .split('\n')
    .filter((line) => line.trim() !== '');
}

describe('historyDirOf', () => {
  it('按账号拼接归档目录并可注入根目录', () => {
    expect(historyDirOf('acc-1', rootDir)).toBe(path.join(rootDir, 'acc-1'));
  });
});

describe('appendHistoryEntry', () => {
  it('按天写入 JSONL，行格式含六个字段', async () => {
    const ts = Date.now();
    const entry = {
      ts,
      chatId: 'private:12345',
      userId: '12345',
      senderName: 'Alice',
      messageId: 'm-1',
      text: '你好',
    };
    await appendHistoryEntry({ accountId: 'acc-1', entry, rootDir });
    const file = path.join(historyDirOf('acc-1', rootDir), `${formatHistoryDay(ts)}.jsonl`);
    expect(fs.existsSync(file)).toBe(true);
    const lines = readLines(file);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual(entry);
  });

  it('并发追加全部落盘且不丢行', async () => {
    const ts = Date.now();
    await Promise.all(
      ['a', 'b', 'c'].map((text) =>
        appendHistoryEntry({
          accountId: 'acc-1',
          entry: { ts, chatId: 'c', userId: 'u', senderName: 's', messageId: text, text },
          rootDir,
        }),
      ),
    );
    const file = path.join(historyDirOf('acc-1', rootDir), `${formatHistoryDay(ts)}.jsonl`);
    expect(readLines(file)).toHaveLength(3);
  });

  it('单日文件超过上限时滚动到 -1 文件', async () => {
    const ts = Date.now();
    const text = 'x'.repeat(80);
    for (let index = 0; index < 4; index += 1) {
      await appendHistoryEntry({
        accountId: 'acc-1',
        entry: {
          ts,
          chatId: 'c',
          userId: 'u',
          senderName: 's',
          messageId: String(index),
          text,
        },
        rootDir,
        maxFileBytes: 150,
      });
    }
    const dir = historyDirOf('acc-1', rootDir);
    expect(fs.existsSync(path.join(dir, `${formatHistoryDay(ts)}.jsonl`))).toBe(true);
    expect(fs.existsSync(path.join(dir, `${formatHistoryDay(ts)}-1.jsonl`))).toBe(true);
  });
});

describe('findByMessageId', () => {
  it('按消息 ID 返回归档原文', async () => {
    const ts = Date.now() - 1000;
    await appendHistoryEntry({
      accountId: 'acc-1',
      rootDir,
      entry: {
        ts,
        chatId: 'group:1',
        userId: '1',
        senderName: 'Alice',
        messageId: 'm-99',
        text: '原文内容',
      },
    });
    await expect(
      findByMessageId({ accountId: 'acc-1', messageId: 'm-99', rootDir }),
    ).resolves.toEqual({
      ts,
      chatId: 'group:1',
      userId: '1',
      senderName: 'Alice',
      messageId: 'm-99',
      text: '原文内容',
    });
  });

  it('会话不匹配时返回 null', async () => {
    const ts = Date.now() - 1000;
    await appendHistoryEntry({
      accountId: 'acc-1',
      rootDir,
      entry: {
        ts,
        chatId: 'group:1',
        userId: '1',
        senderName: 'Alice',
        messageId: 'm-100',
        text: '原文内容',
      },
    });
    await expect(
      findByMessageId({ accountId: 'acc-1', messageId: 'm-100', chatId: 'group:2', rootDir }),
    ).resolves.toBeNull();
  });

  it('不存在或空消息 ID 返回 null', async () => {
    await expect(
      findByMessageId({ accountId: 'acc-1', messageId: 'missing', rootDir }),
    ).resolves.toBeNull();
    await expect(
      findByMessageId({ accountId: 'acc-1', messageId: '   ', rootDir }),
    ).resolves.toBeNull();
  });
});

describe('pruneExpired', () => {
  it('删除 30 天前文件并保留近期文件', async () => {
    const now = Date.now();
    const oldTs = now - 40 * DAY_MS;
    const newTs = now - 1 * DAY_MS;
    const base = { chatId: 'c', userId: 'u', senderName: 's', messageId: 'm', text: 't' };
    await appendHistoryEntry({ accountId: 'acc-1', entry: { ...base, ts: oldTs }, rootDir });
    await appendHistoryEntry({ accountId: 'acc-1', entry: { ...base, ts: newTs }, rootDir });
    const dir = historyDirOf('acc-1', rootDir);
    const removed = await pruneExpired('acc-1', now, rootDir);
    expect(removed).toBe(1);
    expect(fs.existsSync(path.join(dir, `${formatHistoryDay(oldTs)}.jsonl`))).toBe(false);
    expect(fs.existsSync(path.join(dir, `${formatHistoryDay(newTs)}.jsonl`))).toBe(true);
  });

  it('目录不存在时返回 0', async () => {
    await expect(pruneExpired('missing', Date.now(), rootDir)).resolves.toBe(0);
  });
});
