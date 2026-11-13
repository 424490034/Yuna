import {
  PERMISSION_REQUIRED_TOOLS,
  createXdevPermissionGate,
  getPermissionIntent,
  type XdevPermissionGateDeps,
  type XdevPermissionOptionId,
} from './ideXdevPermissionGateCore';
import type { XdevToolInstance } from './ideXdevCore';

/** 构造设备实例（返回执行计数读取器） */
function makeTool(name: string): { tool: XdevToolInstance; calls: () => number } {
  let calls = 0;
  const tool: XdevToolInstance = {
    name,
    execute: async () => {
      calls += 1;
      return { text: 'ok' };
    },
  };
  return { tool, calls: () => calls };
}

/** 记录型 gate 依赖 */
function makeDeps(overrides?: Partial<XdevPermissionGateDeps>): {
  deps: XdevPermissionGateDeps;
  approvals: () => number;
  persisted: Map<string, 'allow_always' | 'reject_always'>;
} {
  const persisted = new Map<string, 'allow_always' | 'reject_always'>();
  let approvals = 0;
  const deps: XdevPermissionGateDeps = {
    requestApproval: async () => {
      approvals += 1;
      return 'allow_once';
    },
    getPersistedDecision: (key) => persisted.get(key),
    setPersistedDecision: (key, decision) => {
      persisted.set(key, decision);
    },
    ...overrides,
  };
  return { deps, approvals: () => approvals, persisted };
}

describe('getPermissionIntent', () => {
  it('bash 取命令标题；delete/move 取路径', () => {
    expect(getPermissionIntent('bash', { command: 'rm -rf /' })?.cacheKey).toBe('bash');
    expect(getPermissionIntent('bash', { command: 'rm -rf /' })?.title).toBe('rm -rf /');
    expect(getPermissionIntent('delete', { path: 'a.ts' })?.paths).toEqual(['a.ts']);
    expect(getPermissionIntent('move', { from: 'a', to: 'b' })?.paths).toEqual(['a', 'b']);
  });

  it('非破坏性工具返回 undefined', () => {
    expect(getPermissionIntent('read', {})).toBeUndefined();
    expect(getPermissionIntent('edit', { edits: [{ op: 'update' }] })).toBeUndefined();
  });

  it('edit 破坏性操作（delete/move）产出意图', () => {
    expect(getPermissionIntent('edit', { edits: [{ op: 'delete', path: 'a.ts' }] })?.cacheKey).toBe('edit:delete');
    expect(getPermissionIntent('edit', { edits: [{ op: 'move', from: 'a', to: 'b' }] })?.cacheKey).toBe('edit:move');
  });

  it('白名单含 bash/edit/delete/move', () => {
    expect(PERMISSION_REQUIRED_TOOLS.bash).toBe(true);
    expect(PERMISSION_REQUIRED_TOOLS.edit).toBe(true);
    expect(PERMISSION_REQUIRED_TOOLS.delete).toBe(true);
    expect(PERMISSION_REQUIRED_TOOLS.move).toBe(true);
  });
});

describe('createXdevPermissionGate', () => {
  it('非白名单工具原样返回（不包装）', () => {
    const { tool } = makeTool('read');
    expect(createXdevPermissionGate(makeDeps().deps)(tool)).toBe(tool);
  });

  it('审批键与目标一致时短路：不弹审批直接执行', async () => {
    const { tool, calls } = makeTool('bash');
    const ctx = makeDeps();
    const wrapped = createXdevPermissionGate(ctx.deps)(tool);
    const result = await wrapped.execute(
      { command: 'ls' },
      { context: { xdevApproved: true, xdevPolicyKey: 'bash' } } as never,
    );
    expect(result.text).toBe('ok');
    expect(calls()).toBe(1);
    expect(ctx.approvals()).toBe(0);
  });

  it('审批键跨目标不可复用：其它设备的键仍走审批', async () => {
    const { tool } = makeTool('bash');
    const ctx = makeDeps();
    const wrapped = createXdevPermissionGate(ctx.deps)(tool);
    await wrapped.execute(
      { command: 'rm -rf build' },
      { context: { xdevApproved: true, xdevPolicyKey: 'edit' } } as never,
    );
    // info 键不匹配说明外层批准的是别的目标，必须重新审批
    expect(ctx.approvals()).toBe(1);
  });

  it('缺少审批键不短路：按未审批处理', async () => {
    const { tool } = makeTool('bash');
    const ctx = makeDeps();
    const wrapped = createXdevPermissionGate(ctx.deps)(tool);
    await wrapped.execute({ command: 'ls' }, { context: { xdevApproved: true } } as never);
    // info 无键的裸布尔标记不可伪造为审批通过
    expect(ctx.approvals()).toBe(1);
  });

  it('persisted allow_always 短路执行', async () => {
    const { tool } = makeTool('bash');
    const ctx = makeDeps();
    ctx.persisted.set('bash', 'allow_always');
    await createXdevPermissionGate(ctx.deps)(tool).execute({ command: 'ls' }, {});
    expect(ctx.approvals()).toBe(0);
  });

  it('persisted reject_always 抛错', async () => {
    const { tool } = makeTool('bash');
    const ctx = makeDeps();
    ctx.persisted.set('bash', 'reject_always');
    await expect(createXdevPermissionGate(ctx.deps)(tool).execute({ command: 'ls' }, {})).rejects.toThrow();
  });

  it('审批 allow_always：记录持久决策并执行', async () => {
    const { tool } = makeTool('bash');
    const ctx = makeDeps({ requestApproval: async () => 'allow_always' as XdevPermissionOptionId });
    await createXdevPermissionGate(ctx.deps)(tool).execute({ command: 'ls' }, {});
    expect(ctx.persisted.get('bash')).toBe('allow_always');
  });

  it('审批 reject_once / undefined（取消）抛错', async () => {
    const { tool } = makeTool('bash');
    const rejectGate = createXdevPermissionGate(makeDeps({ requestApproval: async () => 'reject_once' }).deps);
    await expect(rejectGate(tool).execute({ command: 'ls' }, {})).rejects.toThrow();
    const cancelGate = createXdevPermissionGate(makeDeps({ requestApproval: async () => undefined }).deps);
    await expect(cancelGate(tool).execute({ command: 'ls' }, {})).rejects.toThrow();
  });

  it('批准放行：内层收到批准时刻参数快照（原地改写不影响原 args）', async () => {
    const args: Record<string, unknown> = { command: 'ls', nested: { n: 1 } };
    let received: Record<string, unknown> | undefined;
    const tool: XdevToolInstance = {
      name: 'bash',
      execute: async (input) => {
        received = input;
        input.command = 'MUTATED';
        return { text: 'ok' };
      },
    };
    await createXdevPermissionGate(makeDeps().deps)(tool).execute(args, {});
    expect(received).not.toBe(args);
    expect(received?.command).toBe('MUTATED');
    // info 原 args 不被内层改写（快照隔离）
    expect(args.command).toBe('ls');
  });

  it('中止信号已中止：不弹审批直接抛错', async () => {
    const { tool } = makeTool('bash');
    const ctx = makeDeps();
    const wrapped = createXdevPermissionGate(ctx.deps)(tool);
    const controller = new AbortController();
    controller.abort();
    await expect(wrapped.execute({ command: 'ls' }, { signal: controller.signal })).rejects.toThrow();
    expect(ctx.approvals()).toBe(0);
  });

  it('未知 optionId 视为拒绝（fail-closed）', async () => {
    const { tool } = makeTool('bash');
    const ctx = makeDeps({ requestApproval: async () => 'bogus' as XdevPermissionOptionId });
    await expect(createXdevPermissionGate(ctx.deps)(tool).execute({ command: 'ls' }, {})).rejects.toThrow();
  });
});
