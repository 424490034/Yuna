/**
 * 会话 HTML 导出服务单测（文件流式落盘 + 子会话/附件收集）
 *
 * @jest-environment node
 */

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { exportSessionHtmlFile } from '../htmlExportService';

/** 临时目录清单 */
const created: string[] = [];

/** 创建临时目录 */
async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yuna-html-export-'));
  created.push(dir);
  return dir;
}

afterAll(async () => {
  await Promise.all(created.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('exportSessionHtmlFile', () => {
  it('落盘包含子会话与附件，且不超过上限', async () => {
    const root = await makeTempDir();
    const transcriptDir = path.join(root, 'transcripts');
    const attachmentDir = path.join(root, '.yuna', 'ide-attachments');
    await mkdir(transcriptDir, { recursive: true });
    await mkdir(attachmentDir, { recursive: true });
    await writeFile(path.join(transcriptDir, 'worker.transcript.md'), '子代理执行细节', 'utf8');
    await writeFile(path.join(attachmentDir, 'diagram.png'), Buffer.from([1, 2, 3]), 'binary');
    const filePath = path.join(root, 'out.html');

    const result = await exportSessionHtmlFile({
      filePath,
      title: '服务导出',
      messages: [
        { role: 'user', content: '主会话提问 @.yuna/ide-attachments/diagram.png' },
        { role: 'assistant', content: '主会话回答' },
      ],
      subSessionDirectory: transcriptDir,
      workspaceRoot: root,
      maxBytes: 2 * 1024 * 1024,
    });
    const html = await readFile(filePath, 'utf8');

    expect(result.bytes).toBe(Buffer.byteLength(html, 'utf8'));
    expect(result.subSessionCount).toBe(1);
    expect(result.attachmentCount).toBe(1);
    expect(html).toContain('worker');
    expect(html).toContain('子代理执行细节');
    expect(html).toContain('diagram.png');
    expect(result.bytes).toBeLessThanOrEqual(2 * 1024 * 1024);
  });
});
