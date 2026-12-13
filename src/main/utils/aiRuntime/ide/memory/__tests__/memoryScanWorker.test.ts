// info memdir 扫描 worker 测试：线程扫描结果与主线程实现一致
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { createMemoryScanWorker, scanMemoryTopicFilesOffMain } from '../memoryScanWorker';

describe('memoryScanWorker', () => {
  let memoryDir = '';

  beforeEach(() => {
    memoryDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-memdir-'));
    fs.mkdirSync(path.join(memoryDir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(memoryDir, 'a.md'), '---\nname: Alpha\ndescription: first\ntype: user\n---\nbody\n', 'utf-8');
    fs.writeFileSync(path.join(memoryDir, 'sub', 'b.md'), '---\nname: Beta\n---\nbody\n', 'utf-8');
    fs.writeFileSync(path.join(memoryDir, 'MEMORY.md'), 'index', 'utf-8');
    fs.writeFileSync(path.join(memoryDir, 'USER.md'), 'profile', 'utf-8');
  });

  afterEach(() => {
    fs.rmSync(memoryDir, { recursive: true, force: true });
  });

  it('扫描主题文件并排除入口与画像', async () => {
    const worker = createMemoryScanWorker();
    try {
      const headers = await worker.scan(memoryDir, 200);
      const names = headers.map((header) => header.filename).sort();
      expect(names).toEqual(['a.md', 'sub/b.md']);
      expect(headers.find((header) => header.filename === 'a.md')?.title).toBe('Alpha');
    } finally {
      await worker.dispose();
    }
  });

  it('进程级入口回退/线程均返回主题文件', async () => {
    const headers = await scanMemoryTopicFilesOffMain(memoryDir, 200);
    expect(headers.map((header) => header.filename).sort()).toEqual(['a.md', 'sub/b.md']);
  });
});
