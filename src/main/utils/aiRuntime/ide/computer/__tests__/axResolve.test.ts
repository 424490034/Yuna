/**
 * @jest-environment node
 */
// info 控件解析用例：按 ref 读取节点、子节点与属性，以及远端 ref 失效处理

import {
  axAttributes,
  axChildren,
  axResolveNode,
  axSnapshot,
} from '../ax';
import { AxRefRegistry } from '../axRefs';
import { DesktopError } from '../errors';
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
  resolve?: unknown;
}): PowerShellRunner {
  return {
    run: jest.fn(async (script: string) => {
      if (script.includes('yuna-ax-snapshot')) {
        return resultOf(handlers.snapshot);
      }
      if (script.includes('yuna-ax-resolve')) {
        return resultOf(handlers.resolve);
      }
      return resultOf({ ok: false, code: 'AX_UNAVAILABLE', message: '未知脚本' });
    }),
  };
}

/** 快捷构造快照并返回 refs 与 ref */
async function prepareRef(index: number): Promise<{
  refs: AxRefRegistry;
  ref: string;
}> {
  const refs = new AxRefRegistry();
  const snapshot = await axSnapshot(
    {
      runner: runnerOf({
        snapshot: {
          ok: true,
          window: { name: '记事本' },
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
            }),
          ],
        },
      }),
      refs,
    },
    { windowId: '100' },
  );
  return { refs, ref: snapshot.nodes[index].ref };
}

describe('axResolveNode', () => {
  it('按 ref 读取节点属性并保留 ref', async () => {
    const { refs, ref } = await prepareRef(1);
    const node = await axResolveNode(
      {
        runner: runnerOf({
          resolve: {
            ok: true,
            node: rawNode({
              path: [0],
              runtimeId: [1, 2],
              role: 'ControlType.Button',
              name: '确定',
              depth: 1,
            }),
          },
        }),
        refs,
      },
      { ref, windowId: '100' },
    );

    expect(node).toMatchObject({
      ref,
      windowId: '100',
      role: 'button',
      name: '确定',
    });
  });

  it('远端元素失效时抛出 ref 过期并清除登记', async () => {
    const { refs, ref } = await prepareRef(1);
    const runtime = {
      runner: runnerOf({
        resolve: {
          ok: false,
          code: 'AX_REF_EXPIRED',
          message: '目标元素路径已变化',
        },
      }),
      refs,
    };

    await expect(axResolveNode(runtime, { ref })).rejects.toMatchObject({
      code: 'AX_REF_EXPIRED',
    });
    expect(() => refs.resolve(ref)).toThrow(DesktopError);
  });

  it('读取子节点', async () => {
    const { refs, ref } = await prepareRef(0);
    const children = await axChildren(
      {
        runner: runnerOf({
          resolve: {
            ok: true,
            nodes: [
              rawNode({
                path: [0],
                runtimeId: [1, 2],
                role: 'ControlType.Button',
                name: '确定',
                depth: 1,
              }),
            ],
          },
        }),
        refs,
      },
      { ref },
    );

    expect(children[0]).toMatchObject({ name: '确定', depth: 1 });
  });

  it('读取属性列表', async () => {
    const { refs, ref } = await prepareRef(0);
    const attributes = await axAttributes(
      {
        runner: runnerOf({
          resolve: {
            ok: true,
            attributes: [
              ['ControlType', 'ControlType.Window'],
              ['Name', '记事本'],
            ],
          },
        }),
        refs,
      },
      { ref },
    );

    expect(attributes).toEqual([
      ['ControlType', 'ControlType.Window'],
      ['Name', '记事本'],
    ]);
  });
});
