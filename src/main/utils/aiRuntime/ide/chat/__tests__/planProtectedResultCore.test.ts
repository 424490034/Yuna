/**
 * planProtectedResultCore 测试 — 计划相关工具结果的压缩保护判定。
 *
 * 保护范围（从紧）：计划族工具产物 / 计划路径读取 / 计划路径命令产物；
 * 普通文件读取可按需重读，不纳入保护。
 */
import path from 'node:path';
import {
  isPlanProtectedToolResult,
  isPlanScopedReadPath,
} from '../planProtectedResultCore';

/** 构造计划保护根（计划目录 + 既有计划文件，与执行期写保护同构） */
function makeRoots(workspaceRoot: string): string[] {
  return [
    path.join(workspaceRoot, '.yuna', 'plans'),
    path.join(workspaceRoot, '.yuna', 'plans', 'approved.md'),
  ];
}

describe('isPlanScopedReadPath 计划路径读取判定', () => {
  const workspaceRoot = path.resolve('/ws');
  const planRoots = makeRoots(workspaceRoot);

  it('计划目录内绝对路径命中', () => {
    expect(
      isPlanScopedReadPath({
        rawPath: path.join(workspaceRoot, '.yuna', 'plans', 'a.md'),
        workspaceRoot,
        planRoots,
      }),
    ).toBe(true);
  });

  it('工作区相对路径命中', () => {
    expect(
      isPlanScopedReadPath({
        rawPath: '.yuna/plans/a.md',
        workspaceRoot,
        planRoots,
      }),
    ).toBe(true);
  });

  it('行号选择器后缀命中既有计划文件', () => {
    expect(
      isPlanScopedReadPath({
        rawPath: `${path.join(workspaceRoot, '.yuna', 'plans', 'approved.md')}:12-40`,
        workspaceRoot,
        planRoots,
      }),
    ).toBe(true);
  });

  it('计划目录外路径不命中', () => {
    expect(
      isPlanScopedReadPath({
        rawPath: 'src/app.ts',
        workspaceRoot,
        planRoots,
      }),
    ).toBe(false);
  });

  it('内部 scheme 引用不命中', () => {
    expect(
      isPlanScopedReadPath({
        rawPath: 'skill://plan/a.md',
        workspaceRoot,
        planRoots,
      }),
    ).toBe(false);
  });

  it('空路径不命中', () => {
    expect(isPlanScopedReadPath({ rawPath: '  ', workspaceRoot, planRoots })).toBe(
      false,
    );
  });
});

describe('isPlanProtectedToolResult 计划保护判定', () => {
  const workspaceRoot = path.resolve('/ws');
  const planRoots = makeRoots(workspaceRoot);

  it('计划族工具产物整工具保护', () => {
    expect(isPlanProtectedToolResult({ tool: 'plan_submit_draft', planRoots })).toBe(
      true,
    );
    expect(isPlanProtectedToolResult({ tool: 'ask_plan_question', planRoots })).toBe(
      true,
    );
  });

  it('计划目录内 read_file 读取受保护（relPath 参数）', () => {
    expect(
      isPlanProtectedToolResult({
        tool: 'read_file',
        args: { relPath: '.yuna/plans/approved.md' },
        workspaceRoot,
        planRoots,
      }),
    ).toBe(true);
  });

  it('计划目录外读取不保护（普通文件可重读）', () => {
    expect(
      isPlanProtectedToolResult({
        tool: 'read_file',
        args: { relPath: 'src/app.ts' },
        workspaceRoot,
        planRoots,
      }),
    ).toBe(false);
  });

  it('计划路径命令产物受保护（绝对路径命令文本命中）', () => {
    expect(
      isPlanProtectedToolResult({
        tool: 'run_command',
        args: {
          command: `cat "${path.join(workspaceRoot, '.yuna', 'plans', 'approved.md')}"`,
        },
        workspaceRoot,
        planRoots,
      }),
    ).toBe(true);
  });

  it('计划目录相对路径命令产物受保护', () => {
    expect(
      isPlanProtectedToolResult({
        tool: 'terminal',
        args: { action: 'run', command: 'cat .yuna/plans/approved.md' },
        workspaceRoot,
        planRoots,
      }),
    ).toBe(true);
  });

  it('普通命令产物不保护', () => {
    expect(
      isPlanProtectedToolResult({
        tool: 'run_command',
        args: { command: 'pnpm test' },
        workspaceRoot,
        planRoots,
      }),
    ).toBe(false);
  });

  it('非读取非命令工具不保护', () => {
    expect(
      isPlanProtectedToolResult({
        tool: 'glob',
        args: { pattern: '.yuna/plans/**' },
        workspaceRoot,
        planRoots,
      }),
    ).toBe(false);
  });

  it('无保护根时一律不保护（零变化兜底）', () => {
    expect(isPlanProtectedToolResult({ tool: 'plan_submit_draft' })).toBe(false);
    expect(
      isPlanProtectedToolResult({
        tool: 'read_file',
        args: { relPath: '.yuna/plans/approved.md' },
        workspaceRoot,
      }),
    ).toBe(false);
  });
});
