import { buildWorkspaceTreeSummary } from '../chat/workspaceContextCore';

describe('buildWorkspaceTreeSummary 工作区树摘要（对齐 Async 原版：一行一文件 + 深层聚合）', () => {
  const files = [
    'package.json',
    'README.md',
    'src/index.ts',
    'src/utils/helpers.ts',
    'src/utils/format.ts',
    'docs/arch.png',
    'public/logo.svg',
    'pnpm-lock.yaml',
  ];

  it('一行一文件 + 目录行 + 资产/lock 过滤', () => {
    const summary = buildWorkspaceTreeSummary(files);
    const lines = summary.split('\n');
    // info 根级文件各占一行
    expect(lines).toContain('package.json');
    expect(lines).toContain('README.md');
    // info 目录行先于其子项；子文件逐行缩进
    const srcIdx = lines.findIndex((l) => l === 'src/');
    expect(srcIdx).toBeGreaterThan(-1);
    expect(lines[srcIdx + 1]).toBe('  index.ts');
    // info 资产与 lock 文件被过滤
    expect(summary).not.toContain('arch.png');
    expect(summary).not.toContain('logo.svg');
    expect(summary).not.toContain('pnpm-lock.yaml');
  });

  it('深层（depth>=3）且文件数>10 的目录聚合为 dir/ (N files)', () => {
    const many: string[] = [];
    for (let i = 0; i < 15; i += 1) {
      many.push(`a/b/c/deep/file${i}.ts`);
    }
    const summary = buildWorkspaceTreeSummary(many, 150);
    // info deep 目录处于 depth=3 且 15 个文件 → 聚合（对齐 Async walk depth 语义）
    expect(summary).toContain('deep/ (15 files)');
    expect(summary).not.toContain('file0.ts');
  });

  it('浅层大目录（depth<3）不聚合，逐行展开', () => {
    const many: string[] = [];
    for (let i = 0; i < 15; i += 1) {
      many.push(`top/file${i}.ts`);
    }
    const summary = buildWorkspaceTreeSummary(many, 150);
    expect(summary).toContain('top/');
    expect(summary).toContain('file0.ts');
  });

  it('行数硬上限 + truncated 标记', () => {
    const many: string[] = [];
    for (let i = 0; i < 300; i += 1) {
      many.push(`dir${i}/file.ts`);
    }
    const summary = buildWorkspaceTreeSummary(many, 20);
    expect(summary).toContain('truncated');
    // info 行数不超过 maxLines + 标题/围栏/截断标记余量
    expect(summary.split('\n').length).toBeLessThanOrEqual(30);
  });

  it('单行长度有界：任何一行不超过 200 字符（防单行失控回归）', () => {
    const many: string[] = [];
    for (let i = 0; i < 200; i += 1) {
      many.push(`a/b/c/x/file${i}.ts`);
    }
    const summary = buildWorkspaceTreeSummary(many, 150);
    for (const line of summary.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(200);
    }
  });
});
