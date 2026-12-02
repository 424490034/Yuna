/**
 * archive 转录核心测试：预算、轮次、缺失与损坏
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readArchiveTranscript } from '../sessionArchiveTranscriptCore';
import { encodeHeaderLine } from '../sessionJsonlCore';
import { sessionFilePath } from '../sessionStoreCore';
import {
  assistantEntry,
  userEntry,
  writeSession,
  type FixtureEntry,
} from './helpers/archiveTranscriptFixture';

/** 每个用例独立临时根 */
async function makeRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-transcript-'));
}

/** 构造多轮会话 */
function manyTurns(count: number, longText: string): FixtureEntry[] {
  const entries: FixtureEntry[] = [];
  for (let index = 1; index <= count; index += 1) {
    entries.push(userEntry(`u${index}`, index * 2, `第${index}轮用户 ${longText}`));
    entries.push(
      assistantEntry({
        id: `a${index}`,
        at: index * 2 + 1,
        content: `第${index}轮回答 ${longText}`,
      }),
    );
  }
  return entries;
}

describe('readArchiveTranscript', () => {
  let root = '';

  beforeEach(async () => {
    root = await makeRoot();
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('预算有界且不整块读取大文件', async () => {
    const longText = '内容'.repeat(300);
    await writeSession({ root, threadId: 'big', entries: manyTurns(300, longText) });
    const view = await readArchiveTranscript({ id: 'big', sessionsRoot: root, budget: 1200 });
    expect(view.text.length).toBeLessThanOrEqual(1200);
    expect(view.truncated).toBe(true);
    expect(view.bytesRead).toBeLessThan(view.totalBytes);
    expect(view.bytesRead).toBeLessThanOrEqual(64 * 1024);
    expect(view.omitted).toBeGreaterThan(0);
    expect(view.text).toContain('第300轮用户');
    expect(view.text).not.toContain('第1轮用户');
    expect(view.estimatedTokens).toBe(Math.ceil(view.text.length / 4));
  });

  it('turns=-1 只保留最近一轮', async () => {
    await writeSession({ root, threadId: 'neg', entries: manyTurns(6, '短内容') });
    const view = await readArchiveTranscript({
      id: 'neg',
      sessionsRoot: root,
      budget: 4000,
      turns: -1,
    });
    expect(view.turns).toBe(1);
    expect(view.truncated).toBe(true);
    expect(view.text).toContain('第6轮用户');
    expect(view.text).toContain('第6轮回答');
    expect(view.text).not.toContain('第5轮');
    expect(view.text).toContain('最近 1 轮');
  });

  it('turns=[-2,-1] 保留最近两轮', async () => {
    await writeSession({ root, threadId: 'range', entries: manyTurns(6, '短内容') });
    const view = await readArchiveTranscript({
      id: 'range',
      sessionsRoot: root,
      budget: 4000,
      turns: [-2, -1],
    });
    expect(view.turns).toBe(2);
    expect(view.text).toContain('第5轮用户');
    expect(view.text).toContain('第6轮用户');
    expect(view.text).not.toContain('第4轮');
  });

  it('turns=1 从文件头选择首轮', async () => {
    await writeSession({ root, threadId: 'first', entries: manyTurns(4, '短内容') });
    const view = await readArchiveTranscript({
      id: 'first',
      sessionsRoot: root,
      budget: 4000,
      turns: 1,
    });
    expect(view.turns).toBe(1);
    expect(view.truncated).toBe(true);
    expect(view.text).toContain('第1轮用户');
    expect(view.text).not.toContain('第2轮用户');
    expect(view.text).toContain('第 1 轮');
  });

  it('缺失会话返回稳定错误', async () => {
    await expect(
      readArchiveTranscript({ id: 'missing', sessionsRoot: root }),
    ).rejects.toMatchObject({ code: 'ARCHIVE_TRANSCRIPT_MISSING' });
  });

  it('损坏头返回稳定错误', async () => {
    const file = sessionFilePath({ root, workspaceKey: 'ws', threadId: 'badheader' });
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, '不是 JSON\n', 'utf8');
    await expect(
      readArchiveTranscript({ id: 'badheader', sessionsRoot: root }),
    ).rejects.toMatchObject({ code: 'ARCHIVE_TRANSCRIPT_INVALID' });
  });

  it('正文无任何可解析记录时返回错误', async () => {
    const file = sessionFilePath({ root, workspaceKey: 'ws', threadId: 'badbody' });
    await fs.mkdir(path.dirname(file), { recursive: true });
    const header = encodeHeaderLine({
      threadId: 'badbody',
      workspaceKey: 'ws',
      title: '坏正文',
      createdAt: 1,
    });
    await fs.writeFile(file, `${header}不是 JSON\n`, 'utf8');
    await expect(
      readArchiveTranscript({ id: 'badbody', sessionsRoot: root }),
    ).rejects.toMatchObject({ code: 'ARCHIVE_TRANSCRIPT_INVALID' });
  });

  it('部分损坏行跳过并计数，不伪造记录', async () => {
    const file = sessionFilePath({ root, workspaceKey: 'ws', threadId: 'partial' });
    await fs.mkdir(path.dirname(file), { recursive: true });
    const header = encodeHeaderLine({
      threadId: 'partial',
      workspaceKey: 'ws',
      title: '部分损坏',
      createdAt: 1,
    });
    const user = JSON.stringify(userEntry('u1', 1, '保留的用户消息'));
    await fs.writeFile(file, `${header}${user}\n不是 JSON\n`, 'utf8');
    const view = await readArchiveTranscript({ id: 'partial', sessionsRoot: root });
    expect(view.corruptLines).toBe(1);
    expect(view.text).toContain('保留的用户消息');
  });

  it('工作区限定可区分同名线程 id', async () => {
    await writeSession({ root, threadId: 'same', workspaceKey: 'a', entries: manyTurns(1, 'A 工作区') });
    await writeSession({ root, threadId: 'same', workspaceKey: 'b', entries: manyTurns(1, 'B 工作区') });
    const view = await readArchiveTranscript({
      id: 'same',
      sessionsRoot: root,
      workspaceKey: 'b',
    });
    expect(view.text).toContain('B 工作区');
    expect(view.text).not.toContain('A 工作区');
  });
});
