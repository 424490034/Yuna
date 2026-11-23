/**
 * @jest-environment node
 */
// info macOS 控件树用例：System Events 脚本参数、节点解析、查询与 ref 子节点/属性读取

import { createDesktopBackend } from '../backend';
import type { CommandResult, CommandRunner } from '../commandRunner';
import { parseMacAxNodes, readMacAx } from '../backends/macosAx';

/** 构造成功命令结果 */
function ok(stdout: string): CommandResult {
  return { stdout, stderr: '', exitCode: 0, timedOut: false, spawnError: null };
}

/** 构造失败命令结果 */
function failed(stderr: string, spawnError: string | null = null): CommandResult {
  return { stdout: '', stderr, exitCode: 1, timedOut: false, spawnError };
}

/** 假命令执行器 */
class FakeRunner implements CommandRunner {
  /** 收到的命令 */
  readonly calls: Array<{ file: string; args: string[] }> = [];

  /** 命令处理器 */
  readonly #handler: (file: string, args: string[]) => CommandResult;

  constructor(handler: (file: string, args: string[]) => CommandResult) {
    this.#handler = handler;
  }

  run(file: string, args: string[]): Promise<CommandResult> {
    this.calls.push({ file, args });
    return Promise.resolve(this.#handler(file, args));
  }
}

/** 显示器原始数据 */
const DISPLAYS = [
  { id: 'screen-1', x: 0, y: 0, width: 1440, height: 900, scaleFactor: 2, primary: true },
];

/** 窗口原始数据 */
const WINDOWS = [
  { handle: 77, title: '示例', processId: 900, processName: 'Demo', x: 0, y: 0, width: 800, height: 600 },
];

/** 控件树节点 */
const NODES = [
  {
    path: [0],
    runtimeId: [0],
    role: 'AXWindow',
    name: '示例',
    automationId: '',
    className: '',
    value: null,
    bounds: { x: 0, y: 0, width: 800, height: 600 },
    enabled: true,
    offscreen: false,
    childCount: 2,
    depth: 0,
  },
  {
    path: [0, 0],
    runtimeId: [0, 0],
    role: 'AXButton',
    name: '确定',
    automationId: '',
    className: '',
    value: null,
    bounds: { x: 10, y: 10, width: 80, height: 30 },
    enabled: true,
    offscreen: false,
    childCount: 0,
    depth: 1,
  },
  {
    path: [0, 1],
    runtimeId: [0, 1],
    role: 'AXTextField',
    name: '输入框',
    automationId: '',
    className: '',
    value: '草稿',
    bounds: { x: 10, y: 60, width: 200, height: 30 },
    enabled: false,
    offscreen: false,
    childCount: 0,
    depth: 1,
  },
];

/** 构造 macOS 控件树命令路由 */
function axRunner(): FakeRunner {
  return new FakeRunner((file, args) => {
    const script = args.join('\n');
    if (script.includes('applicationProcesses')) {
      return ok(JSON.stringify({ ok: true, windowTitle: '示例', nodes: NODES, truncated: false }));
    }
    if (script.includes('CGWindowListCopyWindowInfo')) {
      return ok(JSON.stringify(WINDOWS));
    }
    return ok(JSON.stringify(DISPLAYS));
  });
}

describe('parseMacAxNodes', () => {
  it('规范化非法输入并为缺失字段兜底', () => {
    expect(parseMacAxNodes(null)).toEqual([]);
    const parsed = parseMacAxNodes([
      {
        path: ['0', '1'],
        runtimeId: ['2'],
        role: 12,
        name: null,
        value: 3,
        bounds: { x: '5', y: '6', width: '-1', height: '8' },
        enabled: false,
        depth: '2',
      },
    ]);
    expect(parsed).toEqual([
      {
        path: [0, 1],
        runtimeId: [2],
        role: '12',
        name: '',
        automationId: '',
        className: '',
        value: null,
        bounds: { x: 5, y: 6, width: 0, height: 8 },
        enabled: false,
        offscreen: false,
        childCount: 0,
        depth: 2,
      },
    ]);
  });
});

describe('readMacAx', () => {
  it('通过 osascript 传入进程、标题与上限', async () => {
    const runner = axRunner();
    const read = await readMacAx(runner, {
      pid: 900,
      windowTitle: '示例',
      maxDepth: 3,
      maxNodes: 100,
    });
    expect(read.nodes).toHaveLength(3);
    const call = runner.calls.find((item) => item.file === 'osascript');
    expect(call?.args.slice(0, 2)).toEqual(['-l', 'JavaScript']);
    expect(call?.args.slice(-4)).toEqual(['900', '示例', '3', '100']);
  });

  it('脚本退出非零时提示辅助功能授权', async () => {
    const runner = new FakeRunner(() => failed('not allowed'));
    await expect(
      readMacAx(runner, { pid: 1, windowTitle: '', maxDepth: 2, maxNodes: 10 }),
    ).rejects.toMatchObject({ code: 'PROBE_FAILED', hint: expect.stringContaining('辅助功能') });
  });

  it('未知窗口返回 WINDOW_NOT_FOUND', async () => {
    const runner = new FakeRunner(() =>
      ok(JSON.stringify({ ok: false, code: 'WINDOW_NOT_FOUND', message: '目标进程不存在' })),
    );
    await expect(
      readMacAx(runner, { pid: 1, windowTitle: '', maxDepth: 2, maxNodes: 10 }),
    ).rejects.toMatchObject({ code: 'WINDOW_NOT_FOUND' });
  });
});

describe('macOS 控件树查询与 ref', () => {
  it('按条件查询并读取子节点与属性', async () => {
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: axRunner() });
    const snapshot = await backend.axQuery({ windowId: '77', role: 'AXButton' });
    expect(snapshot.nodes).toHaveLength(1);
    expect(snapshot.nodes[0]?.name).toBe('确定');

    const root = await backend.axSnapshot({ windowId: '77' });
    const children = await backend.axChildren({ ref: root.nodes[0]!.ref, windowId: '77' });
    expect(children.map((item) => item.role)).toEqual(['axbutton', 'axtextfield']);

    const attributes = await backend.axAttributes({ ref: children[0]!.ref, windowId: '77' });
    expect(attributes).toEqual(
      expect.arrayContaining([
        ['role', 'AXButton'],
        ['name', '确定'],
        ['size', '80x30'],
      ]),
    );
    const node = await backend.axNode({ ref: children[1]!.ref, windowId: '77' });
    expect(node.value).toBe('草稿');
    expect(node.enabled).toBe(false);
  });

  it('跨窗口使用 ref 时明确拒绝', async () => {
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: axRunner() });
    const snapshot = await backend.axSnapshot({ windowId: '77' });
    await expect(
      backend.axNode({ ref: snapshot.nodes[0]!.ref, windowId: '78' }),
    ).rejects.toMatchObject({ code: 'AX_REF_WINDOW_MISMATCH' });
  });
});
