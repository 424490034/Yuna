/**
 * archive 转录详情级别测试：full/brief/omit 与 auto 阶梯
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readArchiveTranscript } from '../sessionArchiveTranscriptCore';
import {
  assistantEntry,
  toolEntry,
  userEntry,
  writeSession,
  type FixtureEntry,
} from './helpers/archiveTranscriptFixture';

/** 每个用例独立临时根 */
async function makeRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-transcript-detail-'));
}

/** 构造含思考/正文/调用/结果的一轮会话 */
function richTurn(): { entries: FixtureEntry[]; thinking: string; answer: string; output: string } {
  const thinking = '思考内容'.repeat(80);
  const answer = '回答正文'.repeat(200);
  const output = '工具输出'.repeat(100);
  const entries: FixtureEntry[] = [
    userEntry('u1', 1, '请读取文件'),
    assistantEntry({
      id: 'a1',
      at: 2,
      blocks: [
        { type: 'thinking', text: thinking },
        { type: 'text', text: answer },
        { type: 'tool-call', toolCallId: 'c1', toolName: 'read', input: { path: 'src/a.ts' } },
      ],
    }),
    toolEntry({ id: 't1', at: 3, toolCallId: 'c1', toolName: 'read', output }),
  ];
  return { entries, thinking, answer, output };
}

describe('readArchiveTranscript detail', () => {
  let root = '';

  beforeEach(async () => {
    root = await makeRoot();
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('full 保留全文、参数与结果', async () => {
    const rich = richTurn();
    await writeSession({ root, threadId: 'full', entries: rich.entries });
    const view = await readArchiveTranscript({
      id: 'full',
      sessionsRoot: root,
      detail: 'full',
      budget: 100_000,
    });
    expect(view.detail).toEqual({
      user: 'full',
      assistant: 'full',
      thinking: 'full',
      call: 'full',
      result: 'full',
    });
    expect(view.text).toContain(rich.thinking);
    expect(view.text).toContain(rich.answer);
    expect(view.text).toContain('"path":"src/a.ts"');
    expect(view.text).toContain(rich.output);
  });

  it('brief 截断正文与结果', async () => {
    const rich = richTurn();
    await writeSession({ root, threadId: 'brief', entries: rich.entries });
    const view = await readArchiveTranscript({
      id: 'brief',
      sessionsRoot: root,
      detail: 'brief',
      budget: 100_000,
    });
    expect(view.detail.assistant).toBe('brief');
    expect(view.detail.result).toBe('brief');
    expect(view.text).not.toContain(rich.answer);
    expect(view.text.length).toBeLessThan(rich.thinking.length + rich.answer.length);
  });

  it('omit 只保留轮次头', async () => {
    const rich = richTurn();
    await writeSession({ root, threadId: 'omit', entries: rich.entries });
    const view = await readArchiveTranscript({
      id: 'omit',
      sessionsRoot: root,
      detail: 'omit',
      budget: 100_000,
    });
    expect(view.detail.user).toBe('omit');
    expect(view.text).toContain('#1');
    expect(view.text).not.toContain('请读取文件');
    expect(view.text).not.toContain(rich.answer);
    expect(view.text).not.toContain(rich.thinking);
  });

  it('按种类指定级别只影响该类', async () => {
    const rich = richTurn();
    await writeSession({ root, threadId: 'partial', entries: rich.entries });
    const view = await readArchiveTranscript({
      id: 'partial',
      sessionsRoot: root,
      detail: { assistant: 'omit' },
      budget: 100_000,
    });
    expect(view.detail.assistant).toBe('omit');
    expect(view.detail.thinking).toBe('full');
    expect(view.text).not.toContain(rich.answer);
    expect(view.text).toContain(rich.thinking);
  });

  it('auto 在小预算下逐级降级并保留标记', async () => {
    const user = `用户开头${'甲'.repeat(2000)}`;
    const answer = `回答开头${'乙'.repeat(2000)}`;
    await writeSession({
      root,
      threadId: 'auto',
      entries: [
        userEntry('u1', 1, user),
        assistantEntry({ id: 'a1', at: 2, content: answer }),
      ],
    });
    const view = await readArchiveTranscript({
      id: 'auto',
      sessionsRoot: root,
      budget: 700,
    });
    expect(view.text.length).toBeLessThanOrEqual(700);
    expect(view.detail.assistant).not.toBe('full');
    expect(view.text).toContain('用户开头');
    expect(view.text).toContain('回答开头');
  });
});
