/**
 * @jest-environment node
 */
// info Browser Relay v2 原生窗口测试：帧匹配、可证明归属的页帧与弹窗识别

import {
  detectRaisedWindows,
  formatNativeWindowNotice,
  frameProvesPlacement,
  intersects,
  sameFrame,
  windowsAtFrame,
  within,
  type NativeWindowFrame,
  type NativeWindowInfo,
} from '../nativeWindows';

/** 构造窗口信息 */
function win(
  id: string,
  frame: NativeWindowFrame,
  overrides: Partial<NativeWindowInfo> = {},
): NativeWindowInfo {
  return { id, pid: 100, layer: 0, alpha: 1, ...frame, ...overrides };
}

/** 标签窗口帧 */
const tabFrame: NativeWindowFrame = { x: 100, y: 100, width: 800, height: 600 };

describe('Browser Relay v2 原生窗口', () => {
  it('帧匹配允许两像素误差，越界相交与内嵌判定正确', () => {
    expect(sameFrame(tabFrame, { x: 102, y: 98, width: 801, height: 599 })).toBe(true);
    expect(sameFrame(tabFrame, { x: 120, y: 100, width: 800, height: 600 })).toBe(false);
    expect(intersects({ x: 90, y: 90, width: 40, height: 40 }, tabFrame)).toBe(true);
    expect(within({ x: 200, y: 200, width: 200, height: 120 }, tabFrame)).toBe(true);
    expect(within({ x: 90, y: 90, width: 900, height: 700 }, tabFrame)).toBe(false);
    expect(within({ x: 100, y: 100, width: 800, height: 600 }, tabFrame)).toBe(false);
  });

  it('按帧与进程筛选所属窗口，并只认唯一匹配', () => {
    const roster = [
      win('tab', tabFrame),
      win('other', { x: 1000, y: 100, width: 800, height: 600 }),
      win('alien', tabFrame, { pid: 200 }),
    ];
    expect(windowsAtFrame(roster, tabFrame, 100).map((w) => w.id)).toEqual(['tab']);
    expect(frameProvesPlacement(roster, tabFrame, 100)).toBe(true);
    expect(frameProvesPlacement(roster, { x: 0, y: 0, width: 800, height: 600 }, 100)).toBe(false);
  });

  it('识别标签页上方新出现的浮层与菜单窗口', () => {
    const roster = [
      win('tab', tabFrame),
      win('menu', { x: 300, y: 320, width: 180, height: 220 }, { layer: 101 }),
      win('sheet', { x: 250, y: 240, width: 420, height: 180 }, { layer: 4 }),
    ];
    const raised = detectRaisedWindows({
      roster,
      tabFrame,
      browserPid: 100,
      seen: new Set(['tab']),
      inFront: true,
    });
    expect(raised.map((w) => w.id).sort()).toEqual(['menu', 'sheet']);
  });

  it('未在前的标签不归属任何弹窗', () => {
    const roster = [
      win('tab', tabFrame),
      win('menu', { x: 300, y: 320, width: 180, height: 220 }, { layer: 101 }),
    ];
    expect(
      detectRaisedWindows({
        roster,
        tabFrame,
        browserPid: 100,
        seen: new Set(['tab']),
        inFront: false,
      }),
    ).toEqual([]);
  });

  it('已出现过的窗口不重复上报', () => {
    const roster = [
      win('tab', tabFrame),
      win('menu', { x: 300, y: 320, width: 180, height: 220 }, { layer: 101 }),
    ];
    expect(
      detectRaisedWindows({
        roster,
        tabFrame,
        browserPid: 100,
        seen: new Set(['tab', 'menu']),
        inFront: true,
      }),
    ).toEqual([]);
  });

  it('与页面页帧重合的普通窗口不算弹窗', () => {
    const roster = [
      win('tab', tabFrame),
      win('popup', { x: 120, y: 120, width: 400, height: 300 }),
    ];
    const pageFrames: NativeWindowFrame[] = [{ x: 120, y: 120, width: 400, height: 300 }];
    expect(
      detectRaisedWindows({
        roster,
        tabFrame,
        browserPid: 100,
        seen: new Set(['tab']),
        pageFrames,
        inFront: true,
      }),
    ).toEqual([]);
    expect(
      detectRaisedWindows({
        roster,
        tabFrame,
        browserPid: 100,
        seen: new Set(['tab']),
        inFront: true,
      }),
    ).toEqual([]);
  });

  it('提示文案区分浮层、菜单与先前迟到窗口', () => {
    const menu = win('menu', { x: 300, y: 320, width: 180, height: 220 }, { layer: 101 });
    const sheet = win('sheet', { x: 250, y: 240, width: 420, height: 180 }, { layer: 4 });
    expect(formatNativeWindowNotice(menu, false)).toContain('菜单');
    expect(formatNativeWindowNotice(sheet, false)).toContain('浮层');
    expect(formatNativeWindowNotice(sheet, true)).toContain('上一步调用');
    expect(formatNativeWindowNotice(menu, false)).toContain('id=menu');
  });
});
