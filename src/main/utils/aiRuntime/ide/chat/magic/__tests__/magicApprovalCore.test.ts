/**
 * magicApprovalCore 测试 — 规则放行、审批卡请求、续跑消费与拒绝回调
 */
import {
  buildMagicApprovalDetail,
  createMagicSectionApprover,
  type MagicApprovalDeps,
} from '../magicApprovalCore';

/** 单文件审批目标 */
const TARGET = {
  section: { path: 'src/a.ts', change: '把第一行改成 export const value = 1;' },
  absolutePath: '/workspace/src/a.ts',
  relativePath: 'src/a.ts',
};

/** 记录调用并返回指定结论的审批依赖 */
function makeDeps(overrides: Partial<MagicApprovalDeps> = {}): {
  deps: MagicApprovalDeps;
  waited: Array<{ toolName: string; path: string; detail: string; args: { path: string } }>;
  rejections: number;
} {
  const waited: Array<{ toolName: string; path: string; detail: string; args: { path: string } }> =
    [];
  const state = { rejections: 0 };
  const deps: MagicApprovalDeps = {
    resolveGate: () => ({ action: 'ask' }),
    waitApproval: async (request) => {
      waited.push(request);
      return true;
    },
    approvalKeyForPath: (absolute) => `key:${absolute}`,
    onReject: () => {
      state.rejections += 1;
    },
    ...overrides,
  };
  return {
    deps,
    waited,
    get rejections() {
      return state.rejections;
    },
  };
}

describe('createMagicSectionApprover', () => {
  it('权限门放行时不弹审批卡', async () => {
    const harness = makeDeps({ resolveGate: () => ({ action: 'pass' }) });
    const approve = createMagicSectionApprover(harness.deps);
    await expect(approve(TARGET)).resolves.toBe(true);
    expect(harness.waited).toHaveLength(0);
  });

  it('ask 时经既有审批卡请求路径、摘要与会话键', async () => {
    const harness = makeDeps();
    const approve = createMagicSectionApprover(harness.deps);
    await expect(approve(TARGET)).resolves.toBe(true);
    expect(harness.waited).toEqual([
      {
        toolName: 'edit_file',
        path: 'src/a.ts',
        detail: 'magic 改动：把第一行改成 export const value = 1;',
        args: { path: 'key:/workspace/src/a.ts' },
      },
    ]);
  });

  it('审批拒绝返回 false 并计入拒绝回调', async () => {
    const harness = makeDeps({ waitApproval: async () => false });
    const approve = createMagicSectionApprover(harness.deps);
    await expect(approve(TARGET)).resolves.toBe(false);
    expect(harness.rejections).toBe(1);
  });

  it('权限门拒绝时直接拒绝且不弹卡', async () => {
    const harness = makeDeps({ resolveGate: () => ({ action: 'reject' }) });
    const approve = createMagicSectionApprover(harness.deps);
    await expect(approve(TARGET)).resolves.toBe(false);
    expect(harness.waited).toHaveLength(0);
    expect(harness.rejections).toBe(1);
  });

  it('续跑门已批准时跳过审批卡', async () => {
    const harness = makeDeps({ consumeResume: () => true });
    const approve = createMagicSectionApprover(harness.deps);
    await expect(approve(TARGET)).resolves.toBe(true);
    expect(harness.waited).toHaveLength(0);
  });

  it('续跑门拒绝时跳过审批卡并计入拒绝', async () => {
    const harness = makeDeps({ consumeResume: () => false });
    const approve = createMagicSectionApprover(harness.deps);
    await expect(approve(TARGET)).resolves.toBe(false);
    expect(harness.waited).toHaveLength(0);
    expect(harness.rejections).toBe(1);
  });
});

describe('buildMagicApprovalDetail', () => {
  it('压缩换行与多余空白', () => {
    expect(buildMagicApprovalDetail('  第一行\n\n第二行  ')).toBe('magic 改动：第一行 第二行');
  });

  it('超长改动截断', () => {
    const detail = buildMagicApprovalDetail('x'.repeat(400));
    expect(detail.length).toBeLessThan(200);
    expect(detail.endsWith('…')).toBe(true);
  });
});
