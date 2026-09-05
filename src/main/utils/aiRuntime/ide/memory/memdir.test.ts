// info memdir 会话记忆管线单测：临时目录端到端覆盖写入/扫描/索引/读取与防穿越
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  appendMemoryNotes,
  buildMemoryEntrypoint,
  MEMORY_DIR,
  MEMORY_ENTRYPOINT_NAME,
  readMemoryEntrypoint,
  readMemoryTopicFile,
  scanMemoryTopicFiles,
} from './memdir';

describe('memdir 会话记忆管线', () => {
  let root: string;

  beforeEach(async () => {
    root = path.join(process.cwd(), '.tmp-memdir-test', randomUUID());
    await fs.mkdir(root, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('appendMemoryNotes 写入主题文件并重建入口索引', async () => {
    const written = await appendMemoryNotes(root, [
      { title: '用户偏好', description: '偏好中文回复', type: 'preference', content: '用户偏好中文回复与简洁代码。' },
      { title: '项目事实', description: '使用 pnpm', content: '项目使用 pnpm 管理依赖。' },
    ]);
    expect(written).toHaveLength(2);
    for (const filename of written) {
      const raw = await fs.readFile(path.join(root, MEMORY_DIR, filename), 'utf-8');
      expect(raw.startsWith('---')).toBe(true);
      expect(raw).toContain('name: ');
    }
    const entrypoint = await readMemoryEntrypoint(root);
    expect(entrypoint).toContain('[用户偏好]');
    expect(entrypoint).toContain('[项目事实]');
  });

  it('scanMemoryTopicFiles 扫描主题文件并排除入口索引', async () => {
    await appendMemoryNotes(root, [
      { title: '决策记录', description: '选用 jest', type: 'decision', content: '测试框架采用 jest。' },
    ]);
    const headers = await scanMemoryTopicFiles(path.join(root, MEMORY_DIR));
    expect(headers).toHaveLength(1);
    expect(headers[0].title).toBe('决策记录');
    expect(headers[0].type).toBe('decision');
    // info 入口文件不出现在主题列表中
    expect(headers.some((h) => h.filename === MEMORY_ENTRYPOINT_NAME)).toBe(false);
  });

  it('空 notes 不写任何文件且入口为 null', async () => {
    const written = await appendMemoryNotes(root, []);
    expect(written).toHaveLength(0);
    expect(await readMemoryEntrypoint(root)).toBeNull();
  });

  it('readMemoryTopicFile 支持记忆目录内读取并拒绝穿越', async () => {
    const [filename] = await appendMemoryNotes(root, [
      { title: '经验教训', description: '先读后写', content: '修改前先阅读上下文。' },
    ]);
    expect(await readMemoryTopicFile(root, filename)).toContain('修改前先阅读上下文');
    expect(await readMemoryTopicFile(root, 'not-exist.md')).toBeNull();
    expect(await readMemoryTopicFile(root, '../escape.md')).toBeNull();
    expect(await readMemoryTopicFile(root, `${MEMORY_DIR}/../../outside.md`)).toBeNull();
  });

  it('buildMemoryEntrypoint 按 type 分组排序', () => {
    const line = buildMemoryEntrypoint([
      { filename: 'b.md', filePath: 'b.md', mtimeMs: 1, title: 'B', description: 'desc-b', type: 'fact' },
      { filename: 'a.md', filePath: 'a.md', mtimeMs: 2, title: 'A', description: 'desc-a', type: 'decision' },
    ]);
    const lines = line.split('\n');
    // info type 仅参与分组排序，行内输出 [title](path) - description
    expect(lines[0]).toContain('[A]');
    expect(lines[1]).toContain('[B]');
    expect(lines[0]).toContain('desc-a');
  });
});
