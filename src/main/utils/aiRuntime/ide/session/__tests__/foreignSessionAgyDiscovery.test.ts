/**
 * @jest-environment node
 */
/**
 * Antigravity 会话发现与导入测试
 *
 * 覆盖：history/注释索引、转录择优、目录与文件导入、工具翻译落盘与面包屑。
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { listForeignSessions } from '../foreignSessionDiscoveryService';
import { importForeignSession } from '../foreignSessionImportService';
import { readSessionEntries } from '../sessionStoreCore';

/** JSONL 编码 */
function toJsonl(records: readonly unknown[]): string {
  return records.map((record) => JSON.stringify(record)).join('\n');
}

/** 构造一条可导入的 agy 转录 */
function transcript(): string {
  return toJsonl([
    {
      type: 'USER_INPUT',
      step_index: 0,
      created_at: 1_700_000_000_000,
      content: '<USER_REQUEST>\n你好\n</USER_REQUEST>',
    },
    {
      type: 'PLANNER_RESPONSE',
      step_index: 1,
      created_at: 1_700_000_000_100,
      source: 'MODEL',
      model: 'gemini-x',
      content: '执行',
      status: 'DONE',
      tool_calls: [{ name: 'run_command', args: { CommandLine: 'ls' } }],
    },
    {
      type: 'RUN',
      source: 'MODEL',
      step_index: 2,
      created_at: 1_700_000_000_200,
      status: 'DONE',
      content: 'Command exited with code 0.\n\nCommand output:\n输出',
    },
  ]);
}

/** 创建临时 agy 数据根并写入会话 */
async function createAgyRoot(): Promise<{ root: string; transcriptFile: string }> {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-import-'));
  const root = path.join(base, 'antigravity-cli');
  const logs = path.join(root, 'brain', 'conv1', '.system_generated', 'logs');
  await fs.mkdir(logs, { recursive: true });
  const transcriptFile = path.join(logs, 'transcript_full.jsonl');
  await fs.writeFile(transcriptFile, transcript(), 'utf8');
  await fs.writeFile(
    path.join(root, 'history.jsonl'),
    toJsonl([{ conversationId: 'conv1', display: '首条消息', workspace: '/repo' }]),
    'utf8',
  );
  const annotations = path.join(root, 'annotations');
  await fs.mkdir(annotations, { recursive: true });
  await fs.writeFile(path.join(annotations, 'conv1.pbtxt'), 'title: "会话标题"\n', 'utf8');
  return { root, transcriptFile };
}

describe('Antigravity 会话发现与导入', () => {
  it('从 history 与注释列出会话', async () => {
    const { root } = await createAgyRoot();
    const sessions = await listForeignSessions({ source: 'agy', agyRoot: root, claudeRoot: '', codexRoot: '', sessionRoot: '' });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ source: 'agy', id: 'conv1', title: '会话标题', cwd: '/repo' });
    await fs.rm(path.dirname(root), { recursive: true, force: true });
  });

  it('导入 agy 文件并翻译工具为本地会话', async () => {
    const { root, transcriptFile } = await createAgyRoot();
    const sessionRoot = path.join(path.dirname(root), 'sessions');
    const result = await importForeignSession({
      source: 'agy',
      sourcePath: transcriptFile,
      agyRoot: root,
      workspaceKey: 'ws-a',
      claudeRoot: '',
      codexRoot: '',
      sessionRoot,
      title: '会话标题',
      now: 1_700_000_000_000,
    });
    expect(result.breadcrumb).toMatchObject({ source: 'agy', sourceId: 'conv1' });
    const entries = await readSessionEntries(result.filePath);
    expect(entries.at(-1)).toMatchObject({ kind: 'custom', data: result.breadcrumb });
    const toolBlock = entries
      .filter((entry) => entry.kind === 'message')
      .flatMap((entry) => (entry.kind === 'message' ? entry.blocks ?? [] : []))
      .find((block) => block.type === 'tool-call');
    expect(toolBlock).toMatchObject({ type: 'tool-call', toolName: 'bash', input: { command: 'ls' } });
    await fs.rm(path.dirname(root), { recursive: true, force: true });
  });

  it('导入 agy 分块目录', async () => {
    const { root, transcriptFile } = await createAgyRoot();
    const chunks = path.join(path.dirname(transcriptFile), 'chunks', 'transcript_full');
    await fs.mkdir(chunks, { recursive: true });
    await fs.writeFile(path.join(chunks, '00000001.jsonl'), transcript(), 'utf8');
    const sessionRoot = path.join(path.dirname(root), 'sessions');
    const result = await importForeignSession({
      source: 'agy',
      sourcePath: chunks,
      agyRoot: root,
      workspaceKey: 'ws-a',
      claudeRoot: '',
      codexRoot: '',
      sessionRoot,
      now: 1_700_000_000_000,
    });
    expect(result.messageCount).toBeGreaterThan(0);
    await fs.rm(path.dirname(root), { recursive: true, force: true });
  });
});
