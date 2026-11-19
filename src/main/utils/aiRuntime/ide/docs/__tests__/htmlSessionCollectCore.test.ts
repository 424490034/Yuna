/**
 * 会话 HTML 导出子会话与附件收集单测
 *
 * @jest-environment node
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { collectAttachments, collectSubSessions } from '../htmlSessionCollectCore';

/** 临时目录清单 */
const created: string[] = [];

/** 创建临时目录 */
async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yuna-html-collect-'));
  created.push(dir);
  return dir;
}

afterAll(async () => {
  await Promise.all(created.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('collectSubSessions', () => {
  it('收齐 transcript 文件并应用文本脱敏', async () => {
    const dir = await makeTempDir();
    await writeFile(path.join(dir, 'a.transcript.md'), '第一段 secret', 'utf8');
    await writeFile(path.join(dir, 'b.transcript.md'), '第二段内容', 'utf8');
    await writeFile(path.join(dir, 'ignore.txt'), '忽略', 'utf8');

    const subs = await collectSubSessions({
      directory: dir,
      sanitizeText: (text) => text.replace('secret', '[已脱敏]'),
    });

    expect(subs.map((item) => item.title)).toEqual(['a', 'b']);
    expect(subs[0].content).toContain('[已脱敏]');
    expect(subs[0].content).not.toContain('secret');
  });

  it('目录缺失时返回空列表', async () => {
    const dir = path.join(await makeTempDir(), 'missing');
    await expect(collectSubSessions({ directory: dir })).resolves.toEqual([]);
  });
});

describe('collectAttachments', () => {
  it('从消息正文收集附件并内联小图片', async () => {
    const root = await makeTempDir();
    const attachmentDir = path.join(root, '.yuna', 'ide-attachments');
    await mkdir(attachmentDir, { recursive: true });
    const image = path.join(attachmentDir, 'shot.png');
    await writeFile(image, Buffer.from([1, 2, 3, 4]));
    await writeFile(path.join(attachmentDir, 'notes.txt'), 'note body', 'utf8');

    const attachments = await collectAttachments({
      workspaceRoot: root,
      messages: [
        { content: '看图 @.yuna/ide-attachments/shot.png' },
        { content: '再看 @.yuna/ide-attachments/shot.png 和 @.yuna/ide-attachments/notes.txt' },
      ],
    });

    expect(attachments.map((item) => item.name)).toEqual(['notes.txt', 'shot.png']);
    const screenshot = attachments.find((item) => item.name === 'shot.png');
    expect(screenshot?.bytes).toBe(4);
    expect(screenshot?.imageDataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('拒绝目录逃逸并忽略不存在的文件', async () => {
    const root = await makeTempDir();
    const attachments = await collectAttachments({
      workspaceRoot: root,
      messages: [
        { content: '@.yuna/ide-attachments/../secret.txt' },
        { content: '@.yuna/ide-attachments/missing.png' },
      ],
    });

    expect(attachments).toEqual([]);
  });
});
