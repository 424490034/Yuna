/**
 * 会话包 tar 归档测试
 *
 * 覆盖：打包/解包往返、blob 去重、损坏归档拒绝与说明、成员路径校验。
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { create as createTar } from 'tar';

import { BlobRegistry, blobStoreDirForSessionsRoot } from '../../chat/blobRegistryCore';
import { sanitizeTranscriptFilePart } from '../../chat/subAgentTranscriptCore';
import { writeSessionFile } from '../sessionJsonlCore';
import { sessionFilePath } from '../sessionStoreCore';
import { packSessionArchive } from '../sessionPackArchiveCore';
import { unpackSessionArchiveFile } from '../sessionPackArchiveService';
import { SessionPackError } from '../sessionPackTypes';

/** 创建临时目录 */
async function createTempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'session-archive-'));
}

/** 写入真实会话文件 */
async function writeSession(root: string, threadId: string, content: string): Promise<string> {
  const file = sessionFilePath({ root, workspaceKey: 'ws-a', threadId });
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId, workspaceKey: 'ws-a', title: '会话一', createdAt: 1_700_000_000_000 },
    [
      { id: 'e1', kind: 'message', parentId: null, timestamp: 1_700_000_000_001, role: 'user', content },
    ],
  );
  return file;
}

/** 写入 blob 并返回摘要 */
async function writeBlob(sessionRoot: string, text: string): Promise<string> {
  const registry = new BlobRegistry({ dir: blobStoreDirForSessionsRoot(sessionRoot) });
  const result = registry.putBytes(Buffer.from(text, 'utf8'));
  if (!result) {
    throw new Error('blob 写入失败');
  }
  return result.hash;
}

/** 写入多层附件目录 */
async function writeArtifacts(transcriptsRoot: string, threadId: string, blobRef: string): Promise<string> {
  const dir = path.join(transcriptsRoot, sanitizeTranscriptFilePart(threadId));
  await fs.mkdir(path.join(dir, 'child'), { recursive: true });
  await fs.writeFile(path.join(dir, 'child.transcript.md'), '子会话轨迹\n', 'utf8');
  await fs.writeFile(path.join(dir, 'child', 'helper.transcript.md'), '孙会话轨迹\n', 'utf8');
  await fs.writeFile(
    path.join(dir, '__advisor.reviewer.jsonl'),
    `${JSON.stringify({ id: 'a1', kind: 'message', parentId: null, timestamp: 1, role: 'user', content: blobRef })}\n`,
    'utf8',
  );
  return dir;
}

describe('会话包 tar 归档往返', () => {
  it('打包后解包，会话、附件与 blob 一致且 blob 去重', async () => {
    const root = await createTempDir();
    const sessionRoot = path.join(root, 'sessions');
    const transcriptsRoot = path.join(root, 'subagent_transcripts');
    const packs = path.join(root, 'packs');
    const hash = await writeBlob(sessionRoot, '共享 blob 内容');
    const blobRef = `blob://${hash}`;
    const sessionFile = await writeSession(sessionRoot, 't1', `看图 ${blobRef}`);
    await writeArtifacts(transcriptsRoot, 't1', blobRef);
    const archiveFile = path.join(packs, 't1.tar');

    const packed = await packSessionArchive({
      sessionFile,
      archiveFile,
      artifactsDir: path.join(transcriptsRoot, 't1'),
    });

    expect(packed.id).toBe('t1');
    expect(packed.artifactCount).toBe(3);
    expect(packed.blobCount).toBe(1);
    expect(packed.missingBlobs).toEqual([]);

    const restoredRoot = path.join(root, 'sessions-restored');
    const restoredTranscripts = path.join(root, 'transcripts-restored');
    const unpacked = await unpackSessionArchiveFile({
      archiveFile,
      sessionRoot: restoredRoot,
      workspaceKey: 'ws-a',
      artifactsRoot: restoredTranscripts,
    });

    expect(unpacked.mode).toBe('created');
    expect(unpacked.threadId).toBe('t1');
    expect(unpacked.artifactCount).toBe(3);
    expect(unpacked.blobCount).toBe(1);
    expect(await fs.readFile(unpacked.sessionFile, 'utf8')).toBe(await fs.readFile(sessionFile, 'utf8'));
    expect(await fs.readFile(path.join(unpacked.artifactsDir, 'child', 'helper.transcript.md'), 'utf8')).toContain(
      '孙会话轨迹',
    );
    const restoredBlob = new BlobRegistry({ dir: blobStoreDirForSessionsRoot(restoredRoot) }).get(hash);
    expect(restoredBlob?.toString('utf8')).toBe('共享 blob 内容');
    await fs.rm(root, { recursive: true, force: true });
  });

  it('目标线程已存在时生成新 id 并保留既有会话', async () => {
    const root = await createTempDir();
    const sessionRoot = path.join(root, 'sessions');
    const transcriptsRoot = path.join(root, 'subagent_transcripts');
    const sessionFile = await writeSession(sessionRoot, 't1', '原始内容');
    const archiveFile = path.join(root, 't1.tar');
    await packSessionArchive({
      sessionFile,
      archiveFile,
      artifactsDir: path.join(transcriptsRoot, sanitizeTranscriptFilePart('t1')),
    });

    const unpacked = await unpackSessionArchiveFile({
      archiveFile,
      sessionRoot,
      workspaceKey: 'ws-a',
      artifactsRoot: transcriptsRoot,
    });

    expect(unpacked.mode).toBe('forked');
    expect(unpacked.threadId).toBe('t1-1');
    expect(await fs.readFile(sessionFile, 'utf8')).toContain('原始内容');
    await fs.rm(root, { recursive: true, force: true });
  });
});

describe('会话包 tar 损坏拒绝', () => {
  it('拒绝非 tar 文件并说明原因', async () => {
    const root = await createTempDir();
    const archiveFile = path.join(root, 'broken.tar');
    await fs.writeFile(archiveFile, 'not a tar archive', 'utf8');

    await expect(
      unpackSessionArchiveFile({
        archiveFile,
        sessionRoot: path.join(root, 'sessions'),
        workspaceKey: 'ws-a',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_ARCHIVE' });
    await fs.rm(root, { recursive: true, force: true });
  });

  it('拒绝 blob 摘要不匹配的归档并说明未解包', async () => {
    const root = await createTempDir();
    const staging = path.join(root, 'staging');
    const hash = 'a'.repeat(64);
    await fs.mkdir(path.join(staging, 'blobs'), { recursive: true });
    await fs.writeFile(
      path.join(staging, 'manifest.json'),
      JSON.stringify({
        version: 1,
        id: 't1',
        cwd: 'ws-a',
        title: '会话一',
        workspaceKey: 'ws-a',
        createdAt: 1,
        runtime: 'yuna',
      }),
      'utf8',
    );
    await writeSession(staging, 't1', '内容');
    await fs.copyFile(path.join(staging, 'ws-a', 't1.jsonl'), path.join(staging, 'session.jsonl'));
    await fs.writeFile(path.join(staging, 'blobs', hash), '被篡改的内容', 'utf8');
    const archiveFile = path.join(root, 'bad-blob.tar');
    await createTar({ file: archiveFile, cwd: staging, portable: true }, ['manifest.json', 'session.jsonl', 'blobs']);

    const failure = unpackSessionArchiveFile({
      archiveFile,
      sessionRoot: path.join(root, 'sessions'),
      workspaceKey: 'ws-a',
    });
    await expect(failure).rejects.toBeInstanceOf(SessionPackError);
    await expect(failure).rejects.toMatchObject({ code: 'ARCHIVE_BLOB_CHECKSUM_MISMATCH' });
    await expect(failure).rejects.toThrow('校验失败');
    await fs.rm(root, { recursive: true, force: true });
  });

  it('拒绝归档中的意外成员', async () => {
    const root = await createTempDir();
    const staging = path.join(root, 'staging');
    await fs.mkdir(staging, { recursive: true });
    await fs.writeFile(
      path.join(staging, 'manifest.json'),
      JSON.stringify({
        version: 1,
        id: 't1',
        cwd: 'ws-a',
        title: '会话一',
        workspaceKey: 'ws-a',
        createdAt: 1,
        runtime: 'yuna',
      }),
      'utf8',
    );
    await writeSession(staging, 't1', '内容');
    await fs.copyFile(path.join(staging, 'ws-a', 't1.jsonl'), path.join(staging, 'session.jsonl'));
    await fs.writeFile(path.join(staging, 'extra.txt'), '多余成员', 'utf8');
    const archiveFile = path.join(root, 'extra.tar');
    await createTar({ file: archiveFile, cwd: staging, portable: true }, [
      'manifest.json',
      'session.jsonl',
      'extra.txt',
    ]);

    await expect(
      unpackSessionArchiveFile({
        archiveFile,
        sessionRoot: path.join(root, 'sessions'),
        workspaceKey: 'ws-a',
      }),
    ).rejects.toMatchObject({ code: 'UNSAFE_ARCHIVE_MEMBER' });
    await fs.rm(root, { recursive: true, force: true });
  });
});
