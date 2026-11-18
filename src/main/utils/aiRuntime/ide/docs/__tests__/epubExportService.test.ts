/**
 * 会话 EPUB 导出服务单测（落盘、回读校验与资源收集）
 *
 * @jest-environment node
 */

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { exportSessionEpubFile } from '../epubExportService';
import { readEpubPackage } from '../epubReadbackCore';

/** 1x1 PNG 字节 */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** 创建的临时目录 */
const created: string[] = [];

/** 创建临时目录 */
async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yuna-epub-export-'));
  created.push(dir);
  return dir;
}

afterAll(async () => {
  await Promise.all(created.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('exportSessionEpubFile', () => {
  it('落盘后回读校验通过并收集子会话与图片资源', async () => {
    const root = await makeTempDir();
    const transcriptDir = path.join(root, 'transcripts');
    const attachmentDir = path.join(root, '.yuna', 'ide-attachments');
    await mkdir(transcriptDir, { recursive: true });
    await mkdir(attachmentDir, { recursive: true });
    await writeFile(path.join(transcriptDir, 'worker.transcript.md'), '子代理执行细节', 'utf8');
    await writeFile(path.join(attachmentDir, 'diagram.png'), TINY_PNG);
    const filePath = path.join(root, 'out.epub');

    const result = await exportSessionEpubFile({
      filePath,
      title: '会话 EPUB',
      messages: [
        { role: 'user', content: '会话正文 @.yuna/ide-attachments/diagram.png' },
        { role: 'assistant', content: '会话回答' },
      ],
      subSessionDirectory: transcriptDir,
      workspaceRoot: root,
    });
    const buffer = await readFile(filePath);
    const report = readEpubPackage(buffer);

    expect(result.verified).toBe(true);
    expect(result.chapterCount).toBeGreaterThanOrEqual(1);
    expect(result.subSessionCount).toBe(1);
    expect(result.attachmentCount).toBe(1);
    expect(result.resources).toBe(1);
    expect(report.ok).toBe(true);
    expect(report.resources).toHaveLength(1);
  });
});
