import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  buildStructuredWorkspaceFolders,
  expandStructuredUserRefsWithWorkspaceFiles,
  listWorkspaceRelativeFiles,
} from '../chat/workspaceContextCore';

/** 临时工作区（测试结束清理） */
let root = '';

describe('工作区枚举 .gitignore 级联', () => {
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-gitignore-'));
    await fs.writeFile(path.join(root, '.gitignore'), '*.log\n!keep.log\nbuild/\n', 'utf-8');
    await fs.mkdir(path.join(root, 'sub'), { recursive: true });
    await fs.writeFile(path.join(root, 'sub', '.gitignore'), 'secret.txt\n', 'utf-8');
    await fs.writeFile(path.join(root, 'a.log'), 'x', 'utf-8');
    await fs.writeFile(path.join(root, 'keep.log'), 'x', 'utf-8');
    await fs.mkdir(path.join(root, 'build'), { recursive: true });
    await fs.writeFile(path.join(root, 'build', 'out.js'), 'x', 'utf-8');
    await fs.writeFile(path.join(root, 'sub', 'secret.txt'), 'x', 'utf-8');
    await fs.writeFile(path.join(root, 'sub', 'ok.ts'), 'export {};\n', 'utf-8');
    await fs.writeFile(path.join(root, 'plain.txt'), 'x', 'utf-8');
  });

  afterEach(async () => {
    if (root) {
      await fs.rm(root, { recursive: true, force: true });
      root = '';
    }
  });

  it('枚举排除根级/嵌套/目录忽略项，保留否定恢复项', async () => {
    const files = await listWorkspaceRelativeFiles(root, Number.POSITIVE_INFINITY);
    expect(files).toContain('keep.log');
    expect(files).toContain('plain.txt');
    expect(files).toContain('sub/ok.ts');
    expect(files).not.toContain('a.log');
    expect(files).not.toContain('build/out.js');
    expect(files).not.toContain('sub/secret.txt');
  });

  it('结构化目录计数不计入被忽略文件', async () => {
    const folders = buildStructuredWorkspaceFolders(root);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看这个目录',
      [{ kind: 'file_ref', relPath: '.', isDir: true }],
      folders,
    );
    // info 目录内文件：keep.log/plain.txt/sub/ok.ts 计入（.gitignore 与 sub/.gitignore 为配置文件计入 5）
    // info a.log/build/out.js/sub/secret.txt 被排除
    expect(out).toContain('### 工作区目录:');
    expect(out).toContain('包含 5 个文件');
  });
});
