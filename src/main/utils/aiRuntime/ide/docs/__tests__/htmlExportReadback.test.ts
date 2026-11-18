/**
 * 会话 HTML 导出回读校验单测
 *
 * @jest-environment node
 */

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { exportSessionHtmlFile } from '../htmlExportService';
import { verifySessionHtml } from '../htmlVerifyCore';

const created: string[] = [];

/** 创建临时目录 */
async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yuna-html-readback-'));
  created.push(dir);
  return dir;
}

afterAll(async () => {
  await Promise.all(created.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('exportSessionHtmlFile 回读', () => {
  it('落盘文件通过结构校验并返回校验结论', async () => {
    const root = await makeTempDir();
    const filePath = path.join(root, 'out.html');

    const result = await exportSessionHtmlFile({
      filePath,
      title: '回读导出',
      messages: [
        { role: 'user', content: '问题一' },
        { role: 'assistant', content: '回答一' },
      ],
    });
    const html = await readFile(filePath, 'utf8');
    const report = verifySessionHtml(html);

    expect(result.verified).toBe(true);
    expect(report.ok).toBe(true);
  });
});
