/**
 * @jest-environment node
 */
// info 会话 tar 归档流式/压缩单测：大会话与 blob 往返、gzip 归档往返、缺失 blob 上报

import { mkdtemp, readFile, rm, stat, appendFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { BlobRegistry, blobStoreDirForSessionsRoot } from '../../chat/blobRegistryCore';
import { sanitizeTranscriptFilePart } from '../../chat/subAgentTranscriptCore';
import { writeSessionFile } from '../sessionJsonlCore';
import { sessionFilePath } from '../sessionStoreCore';
import { packSessionArchive } from '../sessionPackArchiveCore';
import { unpackSessionArchiveFile } from '../sessionPackArchiveService';

// info 创建临时目录
async function createTempDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), 'archive-stream-'));
}

// info 写入真实会话文件（可追加大批消息行）
async function writeLargeSession(
  root: string,
  threadId: string,
  blobRef: string,
  extraLines: number,
): Promise<string> {
  const file = sessionFilePath({ root, workspaceKey: 'ws-a', threadId });
  await mkdir(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId, workspaceKey: 'ws-a', title: '流式会话', createdAt: 1_700_000_000_000 },
    [{ id: 'e1', kind: 'message', parentId: null, timestamp: 1_700_000_000_001, role: 'user', content: blobRef }],
  );
  const tail = Array.from({ length: extraLines }, (_, index) =>
    JSON.stringify({
      id: `e${index + 2}`,
      kind: 'message',
      parentId: null,
      timestamp: 1_700_000_001_000 + index,
      role: 'assistant',
      content: `第 ${index} 行内容 ${'x'.repeat(48)}`,
    }),
  ).join('\n');
  if (tail) {
    await appendFile(file, `\n${tail}\n`, 'utf8');
  }
  return file;
}

// info 写入大 blob 并返回摘要
function writeLargeBlob(sessionRoot: string, text: string): string {
  const result = new BlobRegistry({ dir: blobStoreDirForSessionsRoot(sessionRoot) }).putBytes(
    Buffer.from(text, 'utf8'),
  );
  if (!result) {
    throw new Error('blob 写入失败');
  }
  return result.hash;
}

describe('会话 tar 归档流式与压缩', () => {
  it('大会话与大 blob 默认归档往返一致', async () => {
    const root = await createTempDir();
    try {
      const sessionRoot = path.join(root, 'sessions');
      const hash = writeLargeBlob(sessionRoot, '大 blob 内容'.repeat(150_000));
      const blobRef = `blob://${hash}`;
      const sessionFile = await writeLargeSession(sessionRoot, 't1', blobRef, 4000);
      const archiveFile = path.join(root, 'packs', 't1.tar');

      const packed = await packSessionArchive({
        sessionFile,
        archiveFile,
        artifactsDir: path.join(root, 'subagent_transcripts', sanitizeTranscriptFilePart('t1')),
      });
      expect(packed.blobCount).toBe(1);
      expect(packed.missingBlobs).toEqual([]);
      expect(packed.compressed).toBe(false);

      const restoredRoot = path.join(root, 'restored-sessions');
      const unpacked = await unpackSessionArchiveFile({
        archiveFile,
        sessionRoot: restoredRoot,
        workspaceKey: 'ws-a',
      });
      expect(await readFile(unpacked.sessionFile, 'utf8')).toBe(await readFile(sessionFile, 'utf8'));
      const restoredBlob = new BlobRegistry({ dir: blobStoreDirForSessionsRoot(restoredRoot) }).get(hash);
      expect(restoredBlob?.toString('utf8')).toBe('大 blob 内容'.repeat(150_000));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 60_000);

  it('gzip 压缩归档可被自动识别并往返', async () => {
    const root = await createTempDir();
    try {
      const sessionRoot = path.join(root, 'sessions');
      const hash = writeLargeBlob(sessionRoot, '压缩 blob 内容'.repeat(20_000));
      const sessionFile = await writeLargeSession(sessionRoot, 't2', `blob://${hash}`, 200);
      const archiveFile = path.join(root, 'packs', 't2.tar');

      const packed = await packSessionArchive({
        sessionFile,
        archiveFile,
        artifactsDir: path.join(root, 'subagent_transcripts', sanitizeTranscriptFilePart('t2')),
        compress: true,
        useWorkerCompression: false,
      });
      expect(packed.compressed).toBe(true);
      expect(typeof packed.archiveSha256).toBe('string');
      // info gzip 魔数确认（0x1f 0x8b）
      const head = (await readFile(archiveFile)).subarray(0, 2);
      expect(head[0]).toBe(0x1f);
      expect(head[1]).toBe(0x8b);
      const expected = createHash('sha256').update(await readFile(archiveFile)).digest('hex');
      expect(packed.archiveSha256).toBe(expected);
      expect(packed.archiveBytes).toBe((await stat(archiveFile)).size);

      const restoredRoot = path.join(root, 'restored-sessions');
      const unpacked = await unpackSessionArchiveFile({
        archiveFile,
        sessionRoot: restoredRoot,
        workspaceKey: 'ws-a',
      });
      expect(await readFile(unpacked.sessionFile, 'utf8')).toBe(await readFile(sessionFile, 'utf8'));
      expect(unpacked.blobCount).toBe(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 60_000);

  it('缺失 blob 上报且不阻断归档', async () => {
    const root = await createTempDir();
    try {
      const sessionRoot = path.join(root, 'sessions');
      const missingHash = 'a'.repeat(64);
      const sessionFile = await writeLargeSession(sessionRoot, 't3', `blob://${missingHash}`, 10);
      const archiveFile = path.join(root, 't3.tar');
      const packed = await packSessionArchive({
        sessionFile,
        archiveFile,
        artifactsDir: path.join(root, 'subagent_transcripts', sanitizeTranscriptFilePart('t3')),
      });
      expect(packed.missingBlobs).toEqual([missingHash]);
      expect(packed.blobCount).toBe(0);
      await expect(stat(archiveFile)).resolves.toBeTruthy();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 60_000);
});
