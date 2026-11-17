/**
 * 子会话 / 顾问转录收集测试
 *
 * 覆盖：递归收集、父键与树回读、顾问开关、损坏转录上报与坏行计数。
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { SUBAGENT_TRANSCRIPT_SUFFIX } from '../../chat/subAgentTranscriptCore';
import { SUBAGENT_TOMBSTONE_SUFFIX } from '../../chat/subagentTombstoneCore';
import { collectSubSessionTranscripts } from '../subSessionTranscriptCore';

/** 创建临时目录 */
async function createTempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'subsession-transcripts-'));
}

/** 构造会话头行 */
function headerLine(threadId: string, title: string): string {
  return JSON.stringify({ v: 1, threadId, workspaceKey: 'ws-a', createdAt: 1, title });
}

/** 构造消息行 */
function messageLine(id: string, content: string): string {
  return JSON.stringify({ id, kind: 'message', parentId: null, timestamp: 1, role: 'user', content });
}

describe('子会话转录收集', () => {
  it('递归收集子会话与顾问转录并回读树结构', async () => {
    const root = await createTempDir();
    const transcriptsRoot = path.join(root, 'subagent_transcripts');
    const threadDir = path.join(transcriptsRoot, 't1');
    await fs.mkdir(path.join(threadDir, 'child'), { recursive: true });
    await fs.writeFile(path.join(threadDir, `child${SUBAGENT_TRANSCRIPT_SUFFIX}`), '子会话轨迹', 'utf8');
    await fs.writeFile(path.join(threadDir, 'child', `helper${SUBAGENT_TRANSCRIPT_SUFFIX}`), '孙会话轨迹', 'utf8');
    await fs.writeFile(
      path.join(threadDir, '__advisor.reviewer.jsonl'),
      `${headerLine('advisor-1', '顾问')}\n${messageLine('a1', '建议')}\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(threadDir, `child${SUBAGENT_TRANSCRIPT_SUFFIX}${SUBAGENT_TOMBSTONE_SUFFIX}`),
      '{}',
      'utf8',
    );

    const collection = await collectSubSessionTranscripts({
      transcriptsRoot,
      threadId: 't1',
      includeAdvisors: true,
    });

    expect(collection.records.map((record) => record.key)).toEqual([
      '__advisor.reviewer',
      'child',
      'child/helper',
    ]);
    expect(collection.records.find((record) => record.key === 'child')?.aborted).toBe(true);
    expect(collection.records.find((record) => record.key === 'child/helper')?.parentKey).toBe('child');
    expect(collection.records.find((record) => record.key === '__advisor.reviewer')?.kind).toBe('advisor');
    expect(collection.records.find((record) => record.key === '__advisor.reviewer')?.entryCount).toBe(1);
    expect(collection.tree.maxDepth).toBe(1);
    expect(collection.tree.nodes['child/helper']?.parentThreadId).toBe('child');
    expect(collection.tree.nodes.child?.status).toBe('killed');
    expect(collection.unreadable).toEqual([]);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('排除顾问转录并上报坏头，坏行只计数不阻断', async () => {
    const root = await createTempDir();
    const transcriptsRoot = path.join(root, 'subagent_transcripts');
    const threadDir = path.join(transcriptsRoot, 't1');
    await fs.mkdir(threadDir, { recursive: true });
    await fs.writeFile(path.join(threadDir, '__advisor.reviewer.jsonl'), `${headerLine('a1', '顾问')}\n`, 'utf8');
    await fs.writeFile(path.join(threadDir, 'broken.jsonl'), 'not a json header\n', 'utf8');
    await fs.writeFile(
      path.join(threadDir, 'partial.jsonl'),
      `${headerLine('p1', '部分')}\n${messageLine('m1', '正文')}\n{bad json\n{"id":"x"}\n`,
      'utf8',
    );
    await fs.writeFile(path.join(threadDir, `empty${SUBAGENT_TRANSCRIPT_SUFFIX}`), '   \n', 'utf8');

    const collection = await collectSubSessionTranscripts({
      transcriptsRoot,
      threadId: 't1',
      includeAdvisors: false,
    });

    expect(collection.records.map((record) => record.key)).toEqual(['partial']);
    expect(collection.records[0]?.entryCount).toBe(1);
    expect(collection.records[0]?.malformedRecords).toBe(2);
    expect(collection.malformedRecords).toBe(2);
    expect(collection.unreadable.map((item) => item.key)).toEqual(['broken']);
    expect(collection.unreadable[0]?.reason).toBe('invalid-header');
    expect(collection.tree.roots).toEqual(['partial']);
    await fs.rm(root, { recursive: true, force: true });
  });
});
