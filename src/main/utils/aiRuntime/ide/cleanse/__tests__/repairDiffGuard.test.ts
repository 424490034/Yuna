/**
 * repairDiffGuard 单测 — CL4 修复范围硬校验
 * 覆盖诊断行内变更、越界行、行数变化、文件缺失与执行器集成停止。
 */

import {
  evaluateRepairDiffScope,
  createFileDiffGuard,
  DIFF_SCOPE_VIOLATION_PREFIX,
} from '../repairDiffGuard';
import { createCleanseRepairExecutor } from '../executorAdapter';
import { runRepairLoop } from '../loopCore';
import type { CleanseDiagnostic, CleanseRepairBatch } from '../types';

/** 诊断样例 */
const diagnostics: CleanseDiagnostic[] = [
  { checker: 'tsc', file: 'src/a.ts', line: 2, severity: 'error', message: '类型错误' },
];

/** 构造单批 */
function makeBatch(): CleanseRepairBatch {
  return {
    index: 0,
    groups: [{ file: 'src/a.ts', weight: 1, diagnostics }],
    diagnostics,
    diagnosticCount: 1,
    bytes: 10,
    weight: 1,
  };
}

describe('evaluateRepairDiffScope', () => {
  it('只改诊断行时通过', () => {
    const violations = evaluateRepairDiffScope({
      before: [{ file: 'src/a.ts', content: 'a\nb\nc' }],
      after: [{ file: 'src/a.ts', content: 'a\nB\nc' }],
      diagnostics,
    });
    expect(violations).toEqual([]);
  });

  it('诊断行之外的行变化判为越界并给出行号', () => {
    const violations = evaluateRepairDiffScope({
      before: [{ file: 'src/a.ts', content: 'a\nb\nc' }],
      after: [{ file: 'src/a.ts', content: 'A\nB\nc' }],
      diagnostics,
    });
    expect(violations).toEqual([
      { file: 'src/a.ts', reason: 'out-of-scope-lines', allowedLines: [2], lines: [1] },
    ]);
  });

  it('行数变化直接判越界（禁止结构性重排）', () => {
    const violations = evaluateRepairDiffScope({
      before: [{ file: 'src/a.ts', content: 'a\nb\nc' }],
      after: [{ file: 'src/a.ts', content: 'a\nB' }],
      diagnostics,
    });
    expect(violations[0]).toMatchObject({ file: 'src/a.ts', reason: 'line-count-changed' });
  });

  it('修复后文件缺失判越界', () => {
    const violations = evaluateRepairDiffScope({
      before: [{ file: 'src/a.ts', content: 'a\nb' }],
      after: [{ file: 'src/a.ts', content: null }],
      diagnostics,
    });
    expect(violations[0]).toMatchObject({ file: 'src/a.ts', reason: 'missing-file' });
  });
});

describe('createFileDiffGuard', () => {
  it('注入读取函数完成快照与校验', async () => {
    let content = 'a\nb\nc';
    const guard = createFileDiffGuard({
      projectCwd: 'D:/proj',
      read: async () => content,
    });
    const before = await guard.snapshot(['src/a.ts']);
    content = 'A\nb\nc';
    const violations = await guard.validate({ before, diagnostics });
    expect(violations[0]).toMatchObject({ reason: 'out-of-scope-lines', lines: [1] });
  });
});

describe('执行器修复范围集成', () => {
  it('越界变更回收为失败并带停止前缀', async () => {
    // info 模拟修复前 'a\nb'、修复后新增一行（行数变化）
    let reads = 0;
    const guarded = createCleanseRepairExecutor({
      workspaceRoot: 'D:/proj',
      threadId: 'th1',
      dispatchSubagent: async () => ({ ok: true, output: 'done' }),
      diffGuard: createFileDiffGuard({
        projectCwd: 'D:/proj',
        read: async () => (reads++ === 0 ? 'a\nb' : 'x\na\nb'),
      }),
    });
    const outcome = await guarded.run(makeBatch());
    expect(outcome.success).toBe(false);
    expect(outcome.error?.startsWith(DIFF_SCOPE_VIOLATION_PREFIX)).toBe(true);
    expect(outcome.error).toContain('src/a.ts');
    // info 未注入守卫时保持成功（纯核场景）
    const plain = await createCleanseRepairExecutor({
      workspaceRoot: 'D:/proj',
      threadId: 'th1',
      dispatchSubagent: async () => ({ ok: true, output: 'done' }),
    }).run(makeBatch());
    expect(plain.success).toBe(true);
  });

  it('越界后循环立即停止后续轮次并保留越界记录', async () => {
    let dispatched = 0;
    const summary = await runRepairLoop({
      initialDiagnostics: diagnostics,
      maxRounds: 3,
      executor: {
        run: async (batch) => {
          dispatched += 1;
          return {
            batchIndex: batch.index,
            success: false,
            error: `${DIFF_SCOPE_VIOLATION_PREFIX} src/a.ts: 越界行 1`,
          };
        },
      },
      verify: { run: async () => [] },
    });
    expect(dispatched).toBe(1);
    expect(summary.rounds).toHaveLength(1);
    expect(summary.rounds[0]?.scopeViolations).toHaveLength(1);
    expect(summary.status).toBe('unresolved');
  });
});
