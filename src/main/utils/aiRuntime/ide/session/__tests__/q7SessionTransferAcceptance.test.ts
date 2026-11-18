/**
 * @jest-environment node
 */
// info 六期 Q7 验收：跨目录解包、外部只读导入、协作双端 resync 与连接清理

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { parseHeaderLineSafe, writeSessionFile } from '../sessionJsonlCore';
import { readSessionEntries, sessionFilePath } from '../sessionStoreCore';
import { createFsSessionPackStorage } from '../sessionPackStorage';
import { BlobRegistry, blobStoreDirForSessionsRoot } from '../../chat/blobRegistryCore';
import { sanitizeTranscriptFilePart } from '../../chat/subAgentTranscriptCore';
import {
  handleSessionPackRpc,
  type SessionPackRpcDeps,
} from '../../../../nodeServer/server/ideAsync/sessionPackRpc';

/** 创建临时根目录 */
async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'omp-q7-'));
}

/** 构造会话包 RPC 依赖（导出与导入可指向不同会话根） */
function makeDeps(input: {
  sessionRoot: string;
  packsDirectory: string;
  transcriptsRoot: string;
  foreignClaudeRoot: string;
  foreignCodexRoot: string;
}): SessionPackRpcDeps {
  return {
    storage: createFsSessionPackStorage({ sessionRoot: input.sessionRoot }),
    packsDirectory: input.packsDirectory,
    sessionRoot: input.sessionRoot,
    transcriptsRoot: input.transcriptsRoot,
    foreignClaudeRoot: input.foreignClaudeRoot,
    foreignCodexRoot: input.foreignCodexRoot,
  };
}

/** 读取会话头 */
async function readHeader(file: string): Promise<ReturnType<typeof parseHeaderLineSafe>> {
  const text = await fs.readFile(file, 'utf8');
  return parseHeaderLineSafe(text.split(/\r?\n/, 1)[0] ?? '');
}

describe('Q7 会话包跨目录解包', () => {
  it('从 A 会话根导出并经 RPC 解包到 B 会话根，身份与附件完整', async () => {
    const root = await makeTempRoot();
    const packsDirectory = path.join(root, 'packs');
    const depsA = makeDeps({
      sessionRoot: path.join(root, 'sessions-a'),
      packsDirectory,
      transcriptsRoot: path.join(root, 'transcripts-a'),
      foreignClaudeRoot: path.join(root, '.claude'),
      foreignCodexRoot: path.join(root, '.codex'),
    });
    const depsB = makeDeps({
      sessionRoot: path.join(root, 'sessions-b'),
      packsDirectory,
      transcriptsRoot: path.join(root, 'transcripts-b'),
      foreignClaudeRoot: path.join(root, '.claude'),
      foreignCodexRoot: path.join(root, '.codex'),
    });

    const blob = new BlobRegistry({ dir: blobStoreDirForSessionsRoot(depsA.sessionRoot) })
      .putBytes(Buffer.from('附件字节', 'utf8'));
    expect(blob).not.toBeNull();
    const sessionFile = sessionFilePath({
      root: depsA.sessionRoot,
      workspaceKey: 'ws-a',
      threadId: 't1',
    });
    await fs.mkdir(path.dirname(sessionFile), { recursive: true });
    await writeSessionFile(
      sessionFile,
      { threadId: 't1', workspaceKey: 'ws-a', title: '跨目录', createdAt: 1_700_000_000_000 },
      [
        {
          id: 'e1',
          kind: 'message',
          parentId: null,
          timestamp: 1_700_000_000_001,
          role: 'user',
          content: `看图 blob://${blob?.hash ?? ''}`,
        },
      ],
    );
    const artifactDir = path.join(root, 'transcripts-a', sanitizeTranscriptFilePart('t1'));
    await fs.mkdir(artifactDir, { recursive: true });
    await fs.writeFile(path.join(artifactDir, 'review.md'), '顾问轨迹', 'utf8');

    const exported = await handleSessionPackRpc(
      { action: 'archive-export', threadId: 't1', workspaceKey: 'ws-a', fileName: 't1.tar' },
      depsA,
    );
    expect(exported.ok).toBe(true);

    const imported = await handleSessionPackRpc(
      { action: 'archive-import', fileName: 't1.tar', workspaceKey: 'ws-b', threadId: 't2' },
      depsB,
    );
    expect(imported.ok).toBe(true);
    expect(imported.threadId).toBe('t2');

    const header = await readHeader(imported.filePath ?? '');
    expect(header.damaged).toBe(false);
    expect(header.threadId).toBe('t2');
    expect(header.workspaceKey).toBe('ws-b');
    const entries = await readSessionEntries(imported.filePath ?? '');
    expect(entries.some((entry) => entry.kind === 'message')).toBe(true);
    expect(
      await fs.readFile(
        path.join(root, 'transcripts-b', sanitizeTranscriptFilePart('t2'), 'review.md'),
        'utf8',
      ),
    ).toBe('顾问轨迹');
    expect(
      new BlobRegistry({ dir: blobStoreDirForSessionsRoot(depsB.sessionRoot) }).get(
        blob?.hash ?? '',
      ),
    ).toEqual(Buffer.from('附件字节', 'utf8'));
    await fs.rm(root, { recursive: true, force: true });
  });
});

describe('Q7 外部会话只读导入', () => {
  it('来源文件与目录不变，本地写入新身份与面包屑', async () => {
    const root = await makeTempRoot();
    const claudeRoot = path.join(root, '.claude');
    const projectDir = path.join(claudeRoot, 'projects', 'p1');
    await fs.mkdir(projectDir, { recursive: true });
    const sourceFile = path.join(projectDir, 's1.jsonl');
    const sourceText = `${JSON.stringify({
      type: 'user',
      uuid: 'u1',
      cwd: '/repo',
      timestamp: '2024-01-01T00:00:00Z',
      message: { role: 'user', content: [{ type: 'text', text: '你好' }] },
    })}\n`;
    await fs.writeFile(sourceFile, sourceText, 'utf8');
    const deps = makeDeps({
      sessionRoot: path.join(root, 'sessions'),
      packsDirectory: path.join(root, 'packs'),
      transcriptsRoot: path.join(root, 'transcripts'),
      foreignClaudeRoot: claudeRoot,
      foreignCodexRoot: path.join(root, '.codex'),
    });

    const beforeListing = await fs.readdir(projectDir);
    const listed = await handleSessionPackRpc({ action: 'foreign-list', source: 'claude' }, deps);
    expect(listed.ok).toBe(true);
    expect(listed.sessions?.[0]?.path).toBe(sourceFile);

    const imported = await handleSessionPackRpc(
      { action: 'foreign-import', source: 'claude', sourcePath: sourceFile, workspaceKey: 'ws-local' },
      deps,
    );
    expect(imported.ok).toBe(true);
    expect(await fs.readFile(sourceFile, 'utf8')).toBe(sourceText);
    expect(await fs.readdir(projectDir)).toEqual(beforeListing);
    expect(imported.threadId).not.toBe(imported.breadcrumb?.sourceId);
    const header = await readHeader(imported.filePath ?? '');
    expect(header.threadId).toBe(imported.threadId);
    expect(header.workspaceKey).toBe('ws-local');
    const entries = await readSessionEntries(imported.filePath ?? '');
    expect(entries.at(-1)).toMatchObject({ kind: 'custom', data: imported.breadcrumb });
    await fs.rm(root, { recursive: true, force: true });
  });
});
