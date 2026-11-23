/**
 * @jest-environment node
 */
// info 窗口用例：标题/进程可读、活动窗口标记、多显示器归属与显式选择

import { parseDisplays } from '../coordinates';
import { DesktopError } from '../errors';
import { mapWindows, type RawWindowProbe } from '../windows';

/** 主显示器 */
const PRIMARY = {
  device: '\\\\.\\DISPLAY1',
  primary: true,
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  workX: 0,
  workY: 0,
  workWidth: 1920,
  workHeight: 1040,
  scaleFactor: 1,
};

/** 副显示器 */
const SECONDARY = {
  device: '\\\\.\\DISPLAY2',
  primary: false,
  x: 1920,
  y: 0,
  width: 1280,
  height: 720,
  workX: 1920,
  workY: 0,
  workWidth: 1280,
  workHeight: 680,
  scaleFactor: 1,
};

/** 构造原始窗口 */
function rawWindow(
  overrides: Partial<RawWindowProbe> = {},
): RawWindowProbe {
  return {
    handle: 1001,
    title: '记事本',
    className: 'Notepad',
    processId: 4242,
    processName: 'notepad',
    processPath: 'C:\\Windows\\System32\\notepad.exe',
    x: 100,
    y: 100,
    width: 800,
    height: 600,
    minimized: false,
    active: false,
    ...overrides,
  };
}

describe('mapWindows', () => {
  const displays = parseDisplays([PRIMARY, SECONDARY]);

  it('保留标题、进程与活动标记并维持原层级顺序', () => {
    const windows = mapWindows(
      [
        rawWindow({ handle: 2002, title: '前台窗口', active: true }),
        rawWindow({ handle: 3003, title: '后台窗口' }),
      ],
      displays,
    );

    expect(windows.map((w) => w.id)).toEqual(['2002', '3003']);
    expect(windows[0]).toMatchObject({
      handle: 2002,
      title: '前台窗口',
      processId: 4242,
      processName: 'notepad',
      processPath: 'C:\\Windows\\System32\\notepad.exe',
      displayId: '\\\\.\\DISPLAY1',
      active: true,
      minimized: false,
    });
  });

  it('按枚举顺序标记完全遮挡并同步最小化可见性', () => {
    const windows = mapWindows(
      [
        rawWindow({ handle: 5005, title: '覆盖', x: 0, y: 0, width: 1920, height: 1080 }),
        rawWindow({ handle: 6006, title: '被覆盖', x: 100, y: 100, width: 400, height: 300 }),
        rawWindow({ handle: 7007, title: '最小化', minimized: true }),
      ],
      displays,
    );

    expect(windows.find((item) => item.handle === 6006)?.covered).toBe(true);
    expect(windows.find((item) => item.handle === 5005)?.covered).toBe(false);
    expect(windows.find((item) => item.handle === 7007)?.minimized).toBe(true);
    expect(windows.find((item) => item.handle === 7007)?.onScreen).toBe(false);
  });

  it('多显示器窗口按最大交叉面积归属', () => {
    const windows = mapWindows(
      [
        rawWindow({ handle: 1, x: 2000, y: 50, width: 600, height: 400 }),
        rawWindow({ handle: 2, x: 10, y: 10, width: 600, height: 400 }),
      ],
      displays,
    );

    expect(windows[0].displayId).toBe('\\\\.\\DISPLAY2');
    expect(windows[1].displayId).toBe('\\\\.\\DISPLAY1');
  });

  it('显式选择显示器时只返回该显示器窗口', () => {
    const windows = mapWindows(
      [
        rawWindow({ handle: 1, x: 2000, y: 50, width: 600, height: 400 }),
        rawWindow({ handle: 2, x: 10, y: 10, width: 600, height: 400 }),
      ],
      displays,
      '\\\\.\\DISPLAY2',
    );

    expect(windows).toHaveLength(1);
    expect(windows[0].handle).toBe(1);
  });

  it('不在任何显示器内的窗口归入主显示器但显式选择时被过滤', () => {
    const offscreen = rawWindow({
      handle: 9,
      x: -5000,
      y: -5000,
      width: 300,
      height: 200,
    });

    expect(mapWindows([offscreen], displays)[0].displayId).toBe(
      '\\\\.\\DISPLAY1',
    );
    expect(mapWindows([offscreen], displays, '\\\\.\\DISPLAY2')).toHaveLength(0);
  });

  it('显示器标识无效时明确报错', () => {
    expect(() => mapWindows([], displays, '\\\\.\\DISPLAY9')).toThrow(
      DesktopError,
    );
  });
});
