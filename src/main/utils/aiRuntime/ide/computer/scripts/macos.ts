// info macOS 只读探测脚本：NSScreen 显示器、CGWindowList 窗口与辅助功能权限探测
// info 坐标沿用系统点坐标并由显示器 scaleFactor 标注像素倍率

/** 显示器枚举 JXA */
export const MAC_DISPLAYS_JXA = `
ObjC.import('AppKit');
const screens = $.NSScreen.screens;
const mainHeight = screens.objectAtIndex(0).frame.size.height;
const out = [];
for (let i = 0; i < screens.count; i++) {
  const screen = screens.objectAtIndex(i);
  const frame = screen.frame;
  const visible = screen.visibleFrame;
  out.push({
    id: 'screen-' + (i + 1),
    x: frame.origin.x,
    y: mainHeight - (frame.origin.y + frame.size.height),
    width: frame.size.width,
    height: frame.size.height,
    workX: visible.origin.x,
    workY: mainHeight - (visible.origin.y + visible.size.height),
    workWidth: visible.size.width,
    workHeight: visible.size.height,
    scaleFactor: screen.backingScaleFactor,
    primary: i === 0
  });
}
JSON.stringify(out);
`;

/** 窗口枚举 JXA：包含最小化与其他空间窗口，并标记是否在屏幕上 */
export const MAC_WINDOWS_JXA = `
ObjC.import('CoreGraphics');
const options = $.kCGWindowListOptionAll | $.kCGWindowListExcludeDesktopElements;
const raw = $.CGWindowListCopyWindowInfo(options, $.kCGNullWindowID).js || [];
const out = [];
for (const item of raw) {
  if (Number(item.kCGWindowLayer) !== 0) continue;
  const bounds = item.kCGWindowBounds || {};
  const onscreenValue = item.kCGWindowIsOnscreen;
  const onScreen = !(onscreenValue === undefined || onscreenValue === false || Number(onscreenValue) === 0);
  out.push({
    handle: Number(item.kCGWindowNumber),
    title: String(item.kCGWindowName || ''),
    processId: Number(item.kCGWindowOwnerPID),
    processName: String(item.kCGWindowOwnerName || ''),
    x: Number(bounds.X || bounds.x || 0),
    y: Number(bounds.Y || bounds.y || 0),
    width: Number(bounds.Width || bounds.width || 0),
    height: Number(bounds.Height || bounds.height || 0),
    onScreen
  });
}
JSON.stringify(out);
`;

/** 辅助功能权限探测脚本 */
export const MAC_AX_PROBE_OSA = 'tell application "System Events" to count processes';
