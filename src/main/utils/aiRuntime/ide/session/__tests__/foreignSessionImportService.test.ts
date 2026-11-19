/**
 * 外部会话导入服务测试
 *
 * 覆盖：只读扫描、面包屑、侧栏标题清洗、新身份落盘与路径边界。
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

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

/** 写入一条 Claude 用户消息 */
async function writeClaudeMessage(file: string): Promise<void> {
  await fs.writeFile(
    file,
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
}

describe('外部会话导入服务', () => {
  it('只读扫描并按面包屑写入本地会话', async () => {
    const root = await createTempDir();
    const claudeRoot = path.join(root, '.claude');
    const sessionRoot = path.join(root, 'yuna-sessions');
    const projectDir = path.join(claudeRoot, 'projects', 'p1');
    await fs.mkdir(projectDir, { recursive: true });
    const sourceFile = path.join(projectDir, 's1.jsonl');
    await writeClaudeMessage(sourceFile);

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
    await writeClaudeMessage(sourceFile);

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
    await writeClaudeMessage(sourceFile);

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
