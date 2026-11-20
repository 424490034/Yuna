/**
 * @jest-environment node
 */
// info 控件树用例：快照建 ref、查询过滤、截断标记与 UIA 可用性探测

import { axQuery, axSnapshot, probeAxPermission } from '../ax';
import { AxRefRegistry } from '../axRefs';
import type { PowerShellResult, PowerShellRunner } from '../powershell';

/** 原始节点 */
interface RawNode {
  path: number[];
  runtimeId: number[];
  role: string;
  name: string;
  automationId: string;
  className: string;
  value: string | null;
  bounds: { x: number; y: number; width: number; height: number };
  enabled: boolean;
  offscreen: boolean;
  childCount: number;
  depth: number;
}

/** 构造原始节点 */
function rawNode(overrides: Partial<RawNode> = {}): RawNode {
  return {
    path: [],
    runtimeId: [1],
    role: 'ControlType.Window',
    name: '记事本',
    automationId: '',
    className: 'Notepad',
    value: null,
    bounds: { x: 0, y: 0, width: 800, height: 600 },
    enabled: true,
    offscreen: false,
    childCount: 0,
    depth: 0,
    ...overrides,
  };
}

/** 构造 PowerShell 结果 */
function resultOf(value: unknown): PowerShellResult {
  return {
    stdout: JSON.stringify(value),
    stderr: '',
    exitCode: 0,
    timedOut: false,
  };
}

/** 按脚本标记回放结果的 runner */
function runnerOf(handlers: {
  snapshot?: unknown;
  query?: unknown;
}): PowerShellRunner {
  return {
    run: jest.fn(async (script: string) => {
      if (script.includes('yuna-ax-snapshot')) {
        return resultOf(handlers.snapshot);
      }
      if (script.includes('yuna-ax-query')) {
        return resultOf(handlers.query);
      }
      return resultOf({ ok: false, code: 'AX_UNAVAILABLE', message: '未知脚本' });
    }),
  };
}

/** 快照成功结果 */
const SNAPSHOT_OK = {
  ok: true,
  window: {
    handle: 100,
    name: '记事本',
    role: 'ControlType.Window',
    className: 'Notepad',
    processId: 42,
  },
  nodes: [
    rawNode(),
    rawNode({
      path: [0],
      runtimeId: [1, 2],
      role: 'ControlType.Button',
      name: '确定',
      automationId: 'okButton',
      className: 'Button',
      depth: 1,
      childCount: 0,
    }),
  ],
};

describe('axSnapshot', () => {
  it('生成带 ref 的节点并渲染可读文本树', async () => {
    const refs = new AxRefRegistry(() => 2000);
    const snapshot = await axSnapshot(
      { runner: runnerOf({ snapshot: SNAPSHOT_OK }), refs },
      { windowId: '100', maxDepth: 4, maxNodes: 100 },
    );

    expect(snapshot.windowId).toBe('100');
    expect(snapshot.windowTitle).toBe('记事本');
    expect(snapshot.nodes).toHaveLength(2);
    expect(snapshot.nodes[0]).toMatchObject({
      windowId: '100',
      role: 'window',
      nativeRole: 'ControlType.Window',
      name: '记事本',
      depth: 0,
    });
    expect(snapshot.nodes[1]).toMatchObject({
      role: 'button',
      name: '确定',
      automationId: 'okButton',
    });
    expect(snapshot.text).toContain('button');
    expect(snapshot.text).toContain('确定');
    expect(snapshot.text).toContain('@ax-');
    expect(snapshot.truncated).toBe(false);
  });

  it('节点数达到上限时标记截断', async () => {
    const refs = new AxRefRegistry();
    const snapshot = await axSnapshot(
      { runner: runnerOf({ snapshot: SNAPSHOT_OK }), refs },
      { windowId: '100', maxDepth: 4, maxNodes: 2 },
    );

    expect(snapshot.truncated).toBe(true);
  });

  it('UIA 不可用时抛出可操作错误', async () => {
    const refs = new AxRefRegistry();
    await expect(
      axSnapshot(
        {
          runner: runnerOf({
            snapshot: { ok: false, code: 'AX_UNAVAILABLE', message: '组件缺失' },
          }),
          refs,
        },
        { windowId: '100' },
      ),
    ).rejects.toMatchObject({ code: 'AX_UNAVAILABLE' });
  });
});

describe('axQuery', () => {
  it('返回查询命中的节点并登记 ref', async () => {
    const refs = new AxRefRegistry();
    const snapshot = await axQuery(
      {
        runner: runnerOf({
          query: { ...SNAPSHOT_OK, nodes: [SNAPSHOT_OK.nodes[1]] },
        }),
        refs,
      },
      { windowId: '100', role: 'Button', name: '确', limit: 20 },
    );

    expect(snapshot.nodes).toHaveLength(1);
    expect(snapshot.nodes[0].name).toBe('确定');
    expect(() => refs.resolve(snapshot.nodes[0].ref)).not.toThrow();
  });
});

describe('probeAxPermission', () => {
  it('UIA 根节点可读时视为已授权', async () => {
    const runner: PowerShellRunner = {
      run: jest.fn(async () => resultOf({ ok: true, childCount: 3 })),
    };
    await expect(probeAxPermission(runner)).resolves.toBe('granted');
  });

  it('UIA 读取失败时视为拒绝', async () => {
    const runner: PowerShellRunner = {
      run: jest.fn(async () =>
        resultOf({ ok: false, code: 'AX_UNAVAILABLE', message: '拒绝访问' }),
      ),
    };
    await expect(probeAxPermission(runner)).resolves.toBe('denied');
  });

  it('PowerShell 不可用时视为不可用而不是已授权', async () => {
    const runner: PowerShellRunner = {
      run: jest.fn(async () => {
        throw new Error('spawn 失败');
      }),
    };
    await expect(probeAxPermission(runner)).resolves.toBe('unavailable');
  });
});
