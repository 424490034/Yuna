/**
 * cleanseService 流式收集与双通道单测（CL2/CL3）
 * 覆盖：未注入初始诊断时边收边派发、报告事件结构化清单与会话文本清单
 */
import { startCleanseRun } from '../cleanseService';
import { makeDeps, makeDiagnostic, waitForRun } from './helpers/cleanseServiceFixture';
import type { DiscoveredChecker } from '../cleanseTypes';

/** 构造 tsc 检查器发现结果 */
function makeChecker(): DiscoveredChecker {
  return {
    id: 'jsts:tsc:.',
    label: 'tsc',
    language: 'TypeScript',
    root: '.',
    binary: 'tsc',
    binaries: ['tsc'],
    args: ['--noEmit'],
    verifyArgs: ['--noEmit'],
    parser: 'tsc',
    command: 'tsc --noEmit',
  };
}

describe('startCleanseRun 流式收集（CL2）', () => {
  it('未注入初始诊断时边收边派发：分批诊断各自成批', async () => {
    const deps = makeDeps();
    deps.discoverSuite = async () => ({ checkers: [makeChecker()], skipped: [] });
    const dispatched: number[] = [];
    deps.buildExecutor = () => ({
      run: async (batch) => {
        dispatched.push(batch.diagnosticCount);
        return { batchIndex: batch.index, success: true, output: '' };
      },
    });
    deps.buildVerifyRunner = () => ({ run: async () => [] });
    deps.collectCheckerStream = async ({ onDiagnostics }) => {
      const first = [makeDiagnostic('src/a.ts', 'R1')];
      const second = [makeDiagnostic('src/b.ts', 'R2')];
      onDiagnostics(first);
      onDiagnostics(second);
      return { checks: [], diagnostics: [...first, ...second] };
    };
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't-stream' });
    await waitForRun(res.runId ?? '');
    expect(dispatched).toEqual([1, 1]);
    const reportEvent = deps.events.find((event) => event.type === 'cleanse_report') as {
      report?: { status?: string; totalInitial?: number; totalRepaired?: number };
    };
    expect(reportEvent.report?.status).toBe('clean');
    expect(reportEvent.report?.totalInitial).toBe(2);
    expect(reportEvent.report?.totalRepaired).toBe(2);
  });
});

describe('startCleanseRun 结构化/文本双通道（CL3）', () => {
  it('报告事件携带结构化清单，会话文本含清单文本通道', async () => {
    const deps = makeDeps();
    const appended: string[] = [];
    deps.appendResult = (_threadId, text) => {
      appended.push(text);
    };
    deps.discoverSuite = async () => ({
      checkers: [makeChecker()],
      skipped: [{ label: 'dotnet build (.)', language: '.NET', reason: 'executable not found: dotnet' }],
    });
    deps.collectCheckerStream = async () => ({
      checks: [
        {
          id: 'jsts:tsc:.',
          label: 'tsc',
          language: 'TypeScript',
          root: '.',
          command: 'tsc --noEmit',
          exitCode: 0,
          diagnostics: [],
        },
      ],
      diagnostics: [],
    });
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't-manifest' });
    await waitForRun(res.runId ?? '');
    const reportEvent = deps.events.find((event) => event.type === 'cleanse_report') as {
      manifest?: { schema?: string; checks?: unknown[]; skipped?: unknown[] };
    };
    expect(reportEvent.manifest?.schema).toBe('cleanse-manifest');
    expect(reportEvent.manifest?.checks).toHaveLength(1);
    expect(reportEvent.manifest?.skipped).toHaveLength(1);
    expect(appended[0]).toContain('检查器清单');
    expect(appended[0]).toContain('tsc');
    expect(appended[0]).toContain('dotnet build (.)');
  });
});
