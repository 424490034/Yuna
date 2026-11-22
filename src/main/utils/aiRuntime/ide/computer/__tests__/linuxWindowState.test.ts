/**
 * @jest-environment node
 */
// info Linux 窗口状态用例：堆叠顺序、活动窗口、最小化与遮挡标记

import type { CommandResult, CommandRunner } from '../commandRunner';
import type { DesktopWindow } from '../types';
import {
  applyX11WindowState,
  parseXpropHidden,
  parseXpropWindowIds,
  readX11WindowState,
} from '../backends/linuxWindows';

/** 构造成功命令结果 */
function ok(stdout: string): CommandResult {
  return { stdout, stderr: '', exitCode: 0, timedOut: false, spawnError: null };
}

/** 构造失败命令结果 */
function failed(spawnError: string | null = null): CommandResult {
  return { stdout: '', stderr: 'xprop failed', exitCode: 1, timedOut: false, spawnError };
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

/** 构造窗口 */
function window(id: number, bounds: DesktopWindow['bounds']): DesktopWindow {
  return {
    id: String(id),
    handle: id,
    displayId: 'D1',
    title: String(id),
    className: '',
    processId: id,
    processName: 'demo',
    processPath: null,
    bounds,
    minimized: false,
    active: false,
  };
}

describe('xprop 解析', () => {
  it('解析窗口句柄列表', () => {
    const stdout = '_NET_CLIENT_LIST_STACKING(WINDOW): window id # 0x200003, 0x200001';
    expect(parseXpropWindowIds(stdout)).toEqual([0x200003, 0x200001]);
  });

  it('识别最小化隐藏状态', () => {
    expect(parseXpropHidden('_NET_WM_STATE(ATOM) = _NET_WM_STATE_HIDDEN')).toBe(true);
    expect(parseXpropHidden('_NET_WM_STATE(ATOM) =')).toBe(false);
  });
});

describe('readX11WindowState', () => {
  it('读取堆叠顺序、活动窗口与隐藏窗口', async () => {
    const runner = new FakeRunner((file, args) => {
      if (file === 'xprop' && args[0] === '-root') {
        return ok(
          [
            '_NET_CLIENT_LIST_STACKING(WINDOW): window id # 0x200001, 0x200002',
            '_NET_ACTIVE_WINDOW(WINDOW): window id # 0x200002',
          ].join('\n'),
        );
      }
      if (args[1] === '0x200001') {
        return ok('_NET_WM_STATE(ATOM) = _NET_WM_STATE_HIDDEN');
      }
      return ok('_NET_WM_STATE(ATOM) =');
    });
    const state = await readX11WindowState(runner, [
      window(0x200001, { x: 0, y: 0, width: 100, height: 100 }),
      window(0x200002, { x: 0, y: 0, width: 100, height: 100 }),
    ]);
    expect(state.supported).toBe(true);
    expect(state.stacking).toEqual([0x200001, 0x200002]);
    expect(state.activeHandle).toBe(0x200002);
    expect(Array.from(state.hidden)).toEqual([0x200001]);
  });

  it('xprop 不可用时明确降级', async () => {
    const runner = new FakeRunner(() => failed('ENOENT'));
    const state = await readX11WindowState(runner, [
      window(0x200001, { x: 0, y: 0, width: 100, height: 100 }),
    ]);
    expect(state.supported).toBe(false);
    expect(state.hidden.size).toBe(0);
    expect(runner.calls).toHaveLength(1);
  });
});

describe('applyX11WindowState', () => {
  it('按堆叠顺序标记活动、最小化与遮挡', () => {
    const windows = [
      window(0x200001, { x: 100, y: 100, width: 400, height: 300 }),
      window(0x200002, { x: 0, y: 0, width: 1920, height: 1080 }),
      window(0x200003, { x: 0, y: 0, width: 200, height: 200 }),
    ];
    const marked = applyX11WindowState(windows, {
      stacking: [0x200001, 0x200002],
      activeHandle: 0x200001,
      hidden: new Set([0x200003]),
      supported: true,
    });
    const byId = new Map(marked.map((item) => [item.id, item]));
    expect(byId.get(String(0x200001))?.covered).toBe(true);
    expect(byId.get(String(0x200002))?.covered).toBe(false);
    expect(byId.get(String(0x200001))?.active).toBe(true);
    expect(byId.get(String(0x200003))?.minimized).toBe(true);
    expect(byId.get(String(0x200003))?.onScreen).toBe(false);
  });

  it('状态不可用时只标记未遮挡，不伪造最小化', () => {
    const marked = applyX11WindowState(
      [window(0x200001, { x: 0, y: 0, width: 100, height: 100 })],
      { stacking: [], activeHandle: null, hidden: new Set(), supported: false },
    );
    expect(marked[0]?.minimized).toBe(false);
    expect(marked[0]?.covered).toBe(false);
  });
});
