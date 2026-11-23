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

/** 窗口枚举 JXA：包含最小化与其他空间窗口，并按前置应用标记活动窗口 */
export const MAC_WINDOWS_JXA = `
ObjC.import('CoreGraphics');
ObjC.import('AppKit');
const frontPid = Number($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier);
const options = $.kCGWindowListOptionAll | $.kCGWindowListExcludeDesktopElements;
const raw = $.CGWindowListCopyWindowInfo(options, $.kCGNullWindowID).js || [];
const out = [];
for (const item of raw) {
  if (Number(item.kCGWindowLayer) !== 0) continue;
  const bounds = item.kCGWindowBounds || {};
  const processId = Number(item.kCGWindowOwnerPID);
  const onscreenValue = item.kCGWindowIsOnscreen;
  const onScreen = !(onscreenValue === undefined || onscreenValue === false || Number(onscreenValue) === 0);
  out.push({
    handle: Number(item.kCGWindowNumber),
    title: String(item.kCGWindowName || ''),
    processId,
    processName: String(item.kCGWindowOwnerName || ''),
    x: Number(bounds.X || bounds.x || 0),
    y: Number(bounds.Y || bounds.y || 0),
    width: Number(bounds.Width || bounds.width || 0),
    height: Number(bounds.Height || bounds.height || 0),
    onScreen,
    active: processId === frontPid
  });
}
JSON.stringify(out);
`;

/** 辅助功能权限探测脚本 */
export const MAC_AX_PROBE_OSA = 'tell application "System Events" to count processes';

/** 输入权限探测脚本：读取 System Events 的 UI 脚本开关，不发送任何输入 */
export const MAC_INPUT_PROBE_OSA = 'tell application "System Events" to get UI elements enabled';

/** 会话与锁屏状态 JXA：读取当前图形会话字典，未知字段保持 null */
export const MAC_SESSION_JXA = `
ObjC.import('CoreGraphics');
const raw = $.CGSessionCopyCurrentDictionary();
const dict = raw && raw.js ? raw.js : null;
const lockedValue = dict ? dict.CGSSessionScreenIsLocked : null;
const onConsoleValue = dict ? dict.kCGSSessionOnConsoleKey : null;
const screenLocked = lockedValue === null || lockedValue === undefined
  ? null
  : Boolean(lockedValue === true || Number(lockedValue) === 1);
const onConsole = onConsoleValue === null || onConsoleValue === undefined
  ? null
  : Boolean(onConsoleValue === true || Number(onConsoleValue) === 1);
JSON.stringify({
  sessionId: onConsole === false ? 0 : 1,
  sessionActive: onConsole,
  screenLocked,
  secureDesktop: false,
  inputDesktopName: screenLocked === true ? 'Locked' : 'Default',
  inputDesktopError: null,
  foregroundHandle: null
});
`;

/** 辅助功能树快照 JXA：按进程与窗口标题递归读取 UI 元素 */
export const MAC_AX_SNAPSHOT_JXA = `
function run(argv) {
  const pid = Number(argv[0]);
  const title = String(argv[1] || '');
  const maxDepth = Number(argv[2]);
  const maxNodes = Number(argv[3]);
  const se = Application('System Events');
  const procs = se.applicationProcesses.whose({ unixId: pid });
  if (procs.length === 0) {
    return JSON.stringify({ ok: false, code: 'WINDOW_NOT_FOUND', message: '目标进程不存在' });
  }
  const proc = procs[0];
  let windows = [];
  try { windows = proc.windows(); } catch (e) { windows = []; }
  let targetWindows = [];
  for (let i = 0; i < windows.length; i++) {
    let name = '';
    try { name = String(windows[i].name()); } catch (e) { name = ''; }
    if (title === '' || name === title) { targetWindows.push(windows[i]); }
  }
  if (targetWindows.length === 0) { targetWindows = windows; }
  const nodes = [];
  let truncated = false;
  const pushNode = (el, path, depth) => {
    let role = 'AXUnknown';
    let name = '';
    let value = null;
    let enabled = true;
    let children = [];
    try { role = String(el.role()); } catch (e) {}
    try { name = String(el.name()); } catch (e) {}
    if (name === '') { try { name = String(el.title()); } catch (e) {} }
    if (name === '') { try { name = String(el.description()); } catch (e) {} }
    try { const v = el.value(); value = typeof v === 'string' ? v : null; } catch (e) {}
    try { enabled = el.enabled() !== false; } catch (e) {}
    try { children = el.uiElements(); } catch (e) { children = []; }
    let x = 0;
    let y = 0;
    let width = 0;
    let height = 0;
    try { const p = el.position(); x = Number(p[0]) || 0; y = Number(p[1]) || 0; } catch (e) {}
    try { const s = el.size(); width = Number(s[0]) || 0; height = Number(s[1]) || 0; } catch (e) {}
    nodes.push({
      path,
      runtimeId: path,
      role,
      name,
      automationId: '',
      className: '',
      value,
      bounds: { x, y, width, height },
      enabled,
      offscreen: false,
      childCount: children.length,
      depth
    });
    if (depth >= maxDepth) { return; }
    for (let i = 0; i < children.length; i++) {
      if (nodes.length >= maxNodes) { truncated = true; return; }
      pushNode(children[i], path.concat(i), depth + 1);
    }
  };
  for (let i = 0; i < targetWindows.length; i++) {
    if (nodes.length >= maxNodes) { truncated = true; break; }
    pushNode(targetWindows[i], [i], 0);
  }
  return JSON.stringify({ ok: true, windowTitle: title, nodes, truncated });
}
`;
