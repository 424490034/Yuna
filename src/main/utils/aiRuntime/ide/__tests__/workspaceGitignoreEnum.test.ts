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
    await fs.writeFile(path.join(root, '.gitignore'), '*.log\n!keep.log\nbuild/\nartifacts/\n', 'utf-8');
    await fs.mkdir(path.join(root, 'sub'), { recursive: true });
    await fs.writeFile(path.join(root, 'sub', '.gitignore'), 'secret.txt\n', 'utf-8');
    await fs.writeFile(path.join(root, 'a.log'), 'x', 'utf-8');
    await fs.writeFile(path.join(root, 'keep.log'), 'x', 'utf-8');
    await fs.mkdir(path.join(root, 'build'), { recursive: true });
    await fs.writeFile(path.join(root, 'build', 'out.js'), 'x', 'utf-8');
    // info artifacts 不在默认忽略集，其排除只能来自级联尾斜杠模式（区分性用例）
    await fs.mkdir(path.join(root, 'artifacts'), { recursive: true });
    await fs.writeFile(path.join(root, 'artifacts', 'keep.txt'), 'x', 'utf-8');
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
    // info artifacts 不在默认忽略集，此断言区分性覆盖级联尾斜杠目录模式
    expect(files).not.toContain('artifacts/keep.txt');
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
    // info a.log/build/out.js/artifacts/keep.txt/sub/secret.txt 被排除
    expect(out).toContain('### 工作区目录:');
    expect(out).toContain('包含 5 个文件');
  });

  it('被忽略文件不占枚举配额', async () => {
    // info 独立子工作区：.gitignore 忽略 a*.ts，多个被忽略文件按字典序先于 visible.ts 出现
    const quotaRoot = path.join(root, 'quota-ws');
    await fs.mkdir(quotaRoot, { recursive: true });
    await fs.writeFile(path.join(quotaRoot, '.gitignore'), 'a*.ts\n', 'utf-8');
    for (let i = 0; i < 6; i += 1) {
      await fs.writeFile(path.join(quotaRoot, `a${i}.ts`), 'x', 'utf-8');
    }
    await fs.writeFile(path.join(quotaRoot, 'visible.ts'), 'export {};\n', 'utf-8');
    // info 小配额 2：被忽略文件若计入 maxFiles，visible.ts 会被截断
    const files = await listWorkspaceRelativeFiles(quotaRoot, 2);
    expect(files).toContain('visible.ts');
    expect(files).not.toContain('a0.ts');
  });
});
