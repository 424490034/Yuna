// info Linux X11 窗口状态：读取堆叠顺序、活动窗口与最小化隐藏状态
// info xprop 不可用时明确降级为未知状态，不伪造最小化或遮挡结果

import type { CommandRunner } from '../commandRunner';
import type { DesktopWindow } from '../types';
import { applyWindowCoverage } from '../windowCoverage';

/** X11 窗口状态快照 */
export interface X11WindowState {
  /** 堆叠顺序，从底到顶的窗口句柄 */
  stacking: number[];
  /** 活动窗口句柄 */
  activeHandle: number | null;
  /** 处于最小化隐藏状态的窗口句柄 */
  hidden: Set<number>;
  /** 根属性是否读取成功 */
  supported: boolean;
}

/** 解析 xprop 输出中的窗口句柄列表 */
export function parseXpropWindowIds(stdout: string): number[] {
  const matches = stdout.match(/0x[0-9a-f]+/gi) ?? [];
  return matches
    .map((value) => Number.parseInt(value, 16))
    .filter((value) => Number.isFinite(value) && value > 0);
}

/** 判断窗口状态是否包含最小化隐藏标记 */
export function parseXpropHidden(stdout: string): boolean {
  return stdout.includes('_NET_WM_STATE_HIDDEN');
}

/** 读取根窗口堆叠顺序与活动窗口 */
async function readRootState(
  runner: CommandRunner,
): Promise<{ stacking: number[]; activeHandle: number | null; supported: boolean }> {
  const result = await runner.run('xprop', [
    '-root',
    '_NET_CLIENT_LIST_STACKING',
    '_NET_ACTIVE_WINDOW',
  ]);
  if (result.exitCode !== 0 || result.spawnError) {
    return { stacking: [], activeHandle: null, supported: false };
  }
  const lines = result.stdout.split(/\r?\n/);
  const stackingLine = lines.find((line) =>
    line.startsWith('_NET_CLIENT_LIST_STACKING'),
  );
  const activeLine = lines.find((line) => line.startsWith('_NET_ACTIVE_WINDOW'));
  const activeIds = activeLine ? parseXpropWindowIds(activeLine) : [];
  return {
    stacking: stackingLine ? parseXpropWindowIds(stackingLine) : [],
    activeHandle: activeIds[0] ?? null,
    supported: true,
  };
}

/** 读取单个窗口的最小化状态，失败时返回 null 表示未知 */
async function readHiddenState(
  runner: CommandRunner,
  handle: number,
): Promise<boolean | null> {
  const result = await runner.run('xprop', [
    '-id',
    `0x${handle.toString(16)}`,
    '_NET_WM_STATE',
  ]);
  if (result.exitCode !== 0 || result.spawnError) {
    return null;
  }
  return parseXpropHidden(result.stdout);
}

/** 读取全部窗口状态，xprop 缺失时返回降级快照 */
export async function readX11WindowState(
  runner: CommandRunner,
  windows: DesktopWindow[],
): Promise<X11WindowState> {
  const root = await readRootState(runner);
  if (!root.supported) {
    return { stacking: [], activeHandle: null, hidden: new Set(), supported: false };
  }
  const hidden = new Set<number>();
  const states = await Promise.all(
    windows.map(async (window) => ({
      handle: window.handle,
      hidden: await readHiddenState(runner, window.handle),
    })),
  );
  for (const state of states) {
    if (state.hidden === true) {
      hidden.add(state.handle);
    }
  }
  return {
    stacking: root.stacking,
    activeHandle: root.activeHandle,
    hidden,
    supported: true,
  };
}

/** 按堆叠顺序排序，未出现在堆叠列表中的窗口保留原顺序并置于末尾 */
function orderByStacking(
  windows: DesktopWindow[],
  stacking: number[],
): DesktopWindow[] {
  if (stacking.length === 0) {
    return windows;
  }
  const original = new Map<number, number>();
  windows.forEach((window, index) => original.set(window.handle, index));
  const rank = new Map<number, number>();
  stacking.forEach((handle, index) => rank.set(handle, index));
  const ordered = [...windows].sort((left, right) => {
    const leftRank = rank.get(left.handle);
    const rightRank = rank.get(right.handle);
    if (leftRank === undefined && rightRank === undefined) {
      return original.get(left.handle)! - original.get(right.handle)!;
    }
    if (leftRank === undefined) {
      return 1;
    }
    if (rightRank === undefined) {
      return -1;
    }
    return leftRank - rightRank;
  });
  // info EWMH 堆叠顺序为从底到顶，遮挡判定需要从前到后
  return ordered.reverse();
}

/** 应用活动、最小化与遮挡状态 */
export function applyX11WindowState(
  windows: DesktopWindow[],
  state: X11WindowState,
): DesktopWindow[] {
  if (!state.supported) {
    return windows.map((window) => ({ ...window, covered: false }));
  }
  const marked = windows.map((window) => {
    const minimized = state.hidden.has(window.handle);
    return {
      ...window,
      minimized,
      active: state.activeHandle === window.handle,
      onScreen: !minimized,
    };
  });
  // info 缺少堆叠顺序时无法判定遮挡，保持未遮挡而不是按 wmctrl 顺序猜测
  if (state.stacking.length === 0) {
    return marked.map((window) => ({ ...window, covered: false }));
  }
  return applyWindowCoverage(orderByStacking(marked, state.stacking));
}
