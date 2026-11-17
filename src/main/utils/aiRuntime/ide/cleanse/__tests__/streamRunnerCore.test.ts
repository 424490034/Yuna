/**
 * 检查器流式收集单测（CL2）
 * 覆盖：会话增量回调与收尾补齐去重、并行收集结构、进程启动失败可诊断
 */
import {
  collectCheckerDiagnostics,
  createCheckerStreamSession,
  type CleanseCheckerRunContext,
} from '../streamRunnerCore';
import type { DiscoveredChecker } from '../cleanseTypes';

/** 构造 tsc 检查器发现结果 */
function makeChecker(id = 'jsts:tsc:.', root = '.'): DiscoveredChecker {
  return {
    id,
    label: 'tsc',
    language: 'TypeScript',
    root,
    binary: 'tsc',
    binaries: ['tsc'],
    args: ['--noEmit'],
    verifyArgs: ['--noEmit'],
    parser: 'tsc',
    command: 'tsc --noEmit',
  };
}

describe('createCheckerStreamSession', () => {
  it('输出增量到达即回调，收尾整段解析补齐且不重复', () => {
    const emitted: string[] = [];
    const session = createCheckerStreamSession({
      checker: makeChecker(),
      projectCwd: 'D:/proj',
      onDiagnostics: diagnostics => {
        for (const diagnostic of diagnostics) emitted.push(String(diagnostic.line));
      },
    });
    session.push('src/a.ts(1,5): error TS1005: expected', '');
    session.push(' token\n', '');
    const result = session.finish(2);
    expect(emitted).toEqual(['1']);
    expect(result.exitCode).toBe(2);
    expect(result.diagnostics).toHaveLength(1);
    expect(result.label).toBe('tsc');
  });

  it('启动失败携带错误原因与空退出码', () => {
    const session = createCheckerStreamSession({
      checker: makeChecker(),
      projectCwd: 'D:/proj',
      onDiagnostics: () => undefined,
    });
    const result = session.finish(null, 'spawn ENOENT');
    expect(result.exitCode).toBeNull();
    expect(result.error).toBe('spawn ENOENT');
    expect(result.diagnostics).toEqual([]);
  });
});

describe('collectCheckerDiagnostics', () => {
  it('并行运行全部检查器并汇总诊断', async () => {
    const seen: string[] = [];
    const summary = await collectCheckerDiagnostics({
      projectCwd: 'D:/proj',
      discovered: [makeChecker('jsts:tsc:.'), makeChecker('jsts:tsc:sub', 'sub')],
      onDiagnostics: diagnostics => {
        for (const diagnostic of diagnostics) seen.push(diagnostic.file ?? '');
      },
      runChecker: async (context: CleanseCheckerRunContext) => {
        context.onStdout(`src/${context.checker.root === '.' ? 'a' : 'b'}.ts(1,2): error TS1: x\n`);
        return 1;
      },
    });
    expect(summary.checks).toHaveLength(2);
    expect(summary.diagnostics).toHaveLength(2);
    expect(seen.sort()).toEqual(['src/a.ts', 'sub/src/b.ts']);
    expect(summary.checks.every(check => check.exitCode === 1)).toBe(true);
  });

  it('单检查器启动失败不拖垮整批收集', async () => {
    const summary = await collectCheckerDiagnostics({
      projectCwd: 'D:/proj',
      discovered: [makeChecker('jsts:tsc:.'), makeChecker('jsts:tsc:sub', 'sub')],
      onDiagnostics: () => undefined,
      runChecker: async (context: CleanseCheckerRunContext) => {
        if (context.checker.root === 'sub') throw new Error('spawn 失败');
        context.onStdout('src/a.ts(1,2): error TS1: x\n');
        return 1;
      },
    });
    expect(summary.checks).toHaveLength(2);
    const failed = summary.checks.find(check => check.root === 'sub');
    expect(failed?.exitCode).toBeNull();
    expect(failed?.error).toContain('spawn');
    expect(summary.diagnostics).toHaveLength(1);
  });
});
