/**
 * 外部会话导入测试
 *
 * 覆盖：Claude/Codex 记录转换、跳过原因、导入面包屑、只读边界。
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { parseForeignSession } from '../foreignSessionImportCore';
import { listForeignSessions } from '../foreignSessionDiscoveryService';
import { importForeignSession } from '../foreignSessionImportService';
import { ForeignSessionError } from '../foreignSessionTypes';
import { readEntries } from '../sessionJsonlCore';
import { readSessionEntries } from '../sessionStoreCore';

/** 创建临时目录 */
async function createTempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'foreign-session-'));
}

/** JSONL 编码 */
function toJsonl(records: readonly unknown[]): string {
  return records.map((record) => JSON.stringify(record)).join('\n');
}

describe('外部会话记录转换', () => {
  it('转换 Claude 消息并逐条记录跳过原因', () => {
    const text = [
      JSON.stringify({ type: 'custom-title', customTitle: '导入标题' }),
      JSON.stringify({
        type: 'user',
        uuid: 'u1',
        cwd: '/repo',
        timestamp: '2024-01-01T00:00:00Z',
        message: { role: 'user', content: [{ type: 'text', text: '你好' }] },
      }),
      JSON.stringify({
        type: 'assistant',
        uuid: 'a1',
        timestamp: '2024-01-01T00:00:01Z',
        message: {
          role: 'assistant',
          model: 'claude-x',
          content: [
            { type: 'thinking', thinking: '思考', signature: 'sig' },
            { type: 'text', text: '回复' },
            { type: 'tool_use', id: 't1', name: 'read', input: { path: 'a.ts' } },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        uuid: 'u2',
        isSidechain: true,
        message: { role: 'user', content: [{ type: 'text', text: '侧链' }] },
      }),
      JSON.stringify({ type: 'system', uuid: 's1' }),
      '{ broken json',
    ].join('\n');

    const result = parseForeignSession({ source: 'claude', text, sourceId: 's1' });

    expect(result.title).toBe('导入标题');
    expect(result.cwd).toBe('/repo');
    expect(result.entries.some((entry) => entry.kind === 'model_change')).toBe(true);
    const messages = result.entries.filter((entry) => entry.kind === 'message');
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({ role: 'user', content: '你好' });
    expect(messages[1].blocks?.map((block) => block.type)).toEqual(['thinking', 'text', 'tool-call']);
    expect(result.skipped.map((item) => item.reason)).toEqual(
      expect.arrayContaining(['sidechain', 'unsupported-record', 'malformed-line']),
    );
  });

  it('清洗 Claude 标题中的控制字符与多余空白', () => {
    const text = [
      JSON.stringify({ type: 'custom-title', customTitle: '  买\n咖啡 \u0007 ' }),
      JSON.stringify({
        type: 'user',
        uuid: 'u1',
        message: { role: 'user', content: [{ type: 'text', text: '你好' }] },
      }),
    ].join('\n');

    const result = parseForeignSession({ source: 'claude', text, sourceId: 's1' });

    expect(result.title).toBe('买 咖啡');
  });

  it('清洗 Codex 线程标题中的控制字符与多余空白', () => {
    const text = toJsonl([
      { type: 'session_meta', payload: { id: 'c1' } },
      { type: 'event_msg', payload: { type: 'thread_name_updated', thread_name: '  Codex\n标题 \t ' } },
      {
        type: 'response_item',
        payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '你好' }] },
      },
    ]);

    const result = parseForeignSession({ source: 'codex', text, sourceId: 'c1' });

    expect(result.title).toBe('Codex 标题');
  });

  it('转换 Codex 响应与事件记录并去重', () => {
    const text = toJsonl([
      { type: 'session_meta', payload: { id: 'c1', cwd: '/repo', timestamp: 1700000000000 } },
      { type: 'turn_context', payload: { model: 'gpt-5' } },
      {
        type: 'response_item',
        payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '你好' }] },
      },
      {
        type: 'response_item',
        payload: { type: 'function_call', call_id: 't1', name: 'shell', arguments: '{}' },
      },
      { type: 'response_item', payload: { type: 'function_call_output', call_id: 't1', output: 'ok' } },
      { type: 'event_msg', payload: { type: 'user_message', message: '你好' } },
      { type: 'event_msg', payload: { type: 'thread_name_updated', thread_name: 'Codex 标题' } },
      { type: 'unknown-type', payload: {} },
    ]);

    const result = parseForeignSession({ source: 'codex', text, sourceId: 'c1' });

    expect(result.sourceId).toBe('c1');
    expect(result.cwd).toBe('/repo');
    expect(result.title).toBe('Codex 标题');
    expect(result.entries.some((entry) => entry.kind === 'model_change')).toBe(true);
    const messages = result.entries.filter((entry) => entry.kind === 'message');
    expect(messages.filter((entry) => entry.role === 'user')).toHaveLength(1);
    expect(messages.some((entry) => entry.role === 'tool')).toBe(true);
    expect(result.skipped.some((item) => item.reason === 'unsupported-record')).toBe(true);
  });
});

describe('外部会话导入服务', () => {
  it('只读扫描并按面包屑写入本地会话', async () => {
    const root = await createTempDir();
    const claudeRoot = path.join(root, '.claude');
    const sessionRoot = path.join(root, 'yuna-sessions');
    const projectDir = path.join(claudeRoot, 'projects', 'p1');
    await fs.mkdir(projectDir, { recursive: true });
    const sourceFile = path.join(projectDir, 's1.jsonl');
    await fs.writeFile(
      sourceFile,
      toJsonl([
        {
          type: 'user',
          uuid: 'u1',
          cwd: '/repo',
          timestamp: '2024-01-01T00:00:00Z',
          message: { role: 'user', content: [{ type: 'text', text: '你好' }] },
        },
      ]),
      'utf8',
    );

    const listing = await listForeignSessions({
      source: 'claude',
      claudeRoot,
      codexRoot: path.join(root, '.codex'),
      sessionRoot,
    });
    expect(listing).toHaveLength(1);
    expect(listing[0].path).toBe(sourceFile);

    const before = await fs.readdir(projectDir);
    const result = await importForeignSession({
      source: 'claude',
      sourcePath: sourceFile,
      workspaceKey: 'ws-a',
      claudeRoot,
      codexRoot: path.join(root, '.codex'),
      sessionRoot,
      now: 1_700_000_000_000,
    });
    const after = await fs.readdir(projectDir);

    expect(after).toEqual(before);
    expect(result.breadcrumb).toMatchObject({
      type: 'foreign_session_import',
      source: 'claude',
      sourceId: 's1',
      sourcePath: sourceFile,
    });
    expect(result.messageCount).toBe(1);
    const entries = await readSessionEntries(result.filePath);
    expect(entries.at(-1)).toMatchObject({ kind: 'custom', data: result.breadcrumb });
    await fs.rm(root, { recursive: true, force: true });
  });

  it('使用清洗后的侧栏标题并落盘新的会话身份', async () => {
    const root = await createTempDir();
    const claudeRoot = path.join(root, '.claude');
    const sessionRoot = path.join(root, 'yuna-sessions');
    const projectDir = path.join(claudeRoot, 'projects', 'p1');
    const sidecarDir = path.join(projectDir, 's1');
    await fs.mkdir(sidecarDir, { recursive: true });
    await fs.writeFile(
      path.join(sidecarDir, 'custom-title.json'),
      JSON.stringify({ customTitle: '  侧栏\n标题 \u0000 ' }),
      'utf8',
    );
    const sourceFile = path.join(projectDir, 's1.jsonl');
    await fs.writeFile(
      sourceFile,
      toJsonl([
        {
          type: 'user',
          uuid: 'u1',
          cwd: '/repo',
          timestamp: '2024-01-01T00:00:00Z',
          message: { role: 'user', content: [{ type: 'text', text: '你好' }] },
        },
      ]),
      'utf8',
    );

    const listing = await listForeignSessions({
      source: 'claude',
      claudeRoot,
      codexRoot: path.join(root, '.codex'),
      sessionRoot,
    });
    expect(listing[0]?.title).toBe('侧栏 标题');

    const result = await importForeignSession({
      source: 'claude',
      sourcePath: sourceFile,
      workspaceKey: 'ws-a',
      claudeRoot,
      codexRoot: path.join(root, '.codex'),
      sessionRoot,
      now: 1_700_000_000_000,
    });

    expect(result.title).toBe('侧栏 标题');
    expect(result.threadId).not.toBe(result.breadcrumb.sourceId);
    const read = await readEntries(result.filePath);
    expect(read.header.threadId).toBe(result.threadId);
    expect(read.header.title).toBe('侧栏 标题');
    expect(read.entries).toHaveLength(2);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('拒绝越出本地会话根的 workspaceKey', async () => {
    const root = await createTempDir();
    const claudeRoot = path.join(root, '.claude');
    const projectDir = path.join(claudeRoot, 'projects', 'p1');
    await fs.mkdir(projectDir, { recursive: true });
    const sourceFile = path.join(projectDir, 's1.jsonl');
    await fs.writeFile(
      sourceFile,
      toJsonl([
        {
          type: 'user',
          uuid: 'u1',
          message: { role: 'user', content: [{ type: 'text', text: '你好' }] },
        },
      ]),
      'utf8',
    );

    await expect(
      importForeignSession({
        source: 'claude',
        sourcePath: sourceFile,
        workspaceKey: '..',
        claudeRoot,
        codexRoot: path.join(root, '.codex'),
        sessionRoot: path.join(root, 'sessions'),
      }),
    ).rejects.toBeInstanceOf(ForeignSessionError);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('拒绝根目录之外的来源路径', async () => {
    const root = await createTempDir();
    await expect(
      importForeignSession({
        source: 'codex',
        sourcePath: path.join(root, 'outside.jsonl'),
        workspaceKey: 'ws-a',
        claudeRoot: path.join(root, 'claude'),
        codexRoot: path.join(root, 'codex'),
        sessionRoot: path.join(root, 'sessions'),
      }),
    ).rejects.toBeInstanceOf(ForeignSessionError);
    await fs.rm(root, { recursive: true, force: true });
  });
});
