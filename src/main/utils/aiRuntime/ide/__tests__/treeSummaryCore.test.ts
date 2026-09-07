import { buildWorkspaceTreeSummary } from '../chat/workspaceContextCore';

describe('buildWorkspaceTreeSummary 工作区树摘要', () => {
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

  it('目录聚合 + 资产过滤 + 浅层优先', () => {
    const summary = buildWorkspaceTreeSummary(files);
    const lines = summary.split('\n');
    // info 根级文件在首行
    expect(lines[0]).toContain('(root)/');
    expect(lines[0]).toContain('package.json');
    expect(lines[0]).toContain('README.md');
    // info src 目录聚合
    expect(summary).toContain('src/  index.ts');
    expect(summary).toContain('src/utils/  helpers.ts format.ts');
    // info 资产与 lock 文件被过滤
    expect(summary).not.toContain('arch.png');
    expect(summary).not.toContain('logo.svg');
    expect(summary).not.toContain('pnpm-lock.yaml');
  });

  it('行数上限截断并附提示', () => {
    const many: string[] = [];
    for (let i = 0; i < 50; i += 1) {
      many.push(`dir${i}/file.ts`);
    }
    const summary = buildWorkspaceTreeSummary(many, 20);
    expect(summary.split('\n').length).toBeLessThanOrEqual(21);
    expect(summary).toContain('已截断');
  });
});
