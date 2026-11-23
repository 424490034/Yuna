// info Browser Relay v2 原生窗口：识别浏览器在标签之上弹出的菜单、面板与气泡
// info 本文件为纯几何逻辑，屏幕窗口清单由调用方注入，缺失清单时返回空结果

/** 窗口帧（屏幕坐标） */
export interface NativeWindowFrame {
  /** 左上角横坐标 */
  x: number;
  /** 左上角纵坐标 */
  y: number;
  /** 宽度 */
  width: number;
  /** 高度 */
  height: number;
}

/** 屏幕窗口信息 */
export interface NativeWindowInfo extends NativeWindowFrame {
  /** 窗口标识 */
  id: string;
  /** 所属进程 */
  pid: number;
  /** 窗口层级：0 为普通窗口 */
  layer: number;
  /** 是否不透明 */
  alpha: number;
  /** 平台是否标记为可见列表项 */
  listed?: boolean;
}

/** 浮层面板最低层级 */
export const NATIVE_WINDOW_FLOATING_LAYER = 3;

/** 弹出菜单最低层级 */
export const NATIVE_WINDOW_MENU_LAYER = 101;

/** 帧匹配允许的像素误差 */
const FRAME_TOLERANCE = 2;

/** 判断两个帧是否近似相同 */
export function sameFrame(a: NativeWindowFrame, b: NativeWindowFrame): boolean {
  return (
    Math.abs(a.x - b.x) <= FRAME_TOLERANCE &&
    Math.abs(a.y - b.y) <= FRAME_TOLERANCE &&
    Math.abs(a.width - b.width) <= FRAME_TOLERANCE &&
    Math.abs(a.height - b.height) <= FRAME_TOLERANCE
  );
}

/** 判断两个帧是否相交 */
export function intersects(a: NativeWindowFrame, b: NativeWindowFrame): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/** 判断窗口是否内嵌在标签窗口内且明显更小 */
export function within(window: NativeWindowFrame, tab: NativeWindowFrame): boolean {
  return (
    window.x >= tab.x - 1 &&
    window.y >= tab.y - 1 &&
    window.x + window.width <= tab.x + tab.width + 1 &&
    window.y + window.height <= tab.y + tab.height + 1 &&
    window.width * window.height < tab.width * tab.height * 0.9
  );
}

/** 取出普通窗口中与指定帧匹配的窗口 */
export function windowsAtFrame(
  roster: readonly NativeWindowInfo[],
  frame: NativeWindowFrame,
  browserPid?: number,
): NativeWindowInfo[] {
  return roster.filter(
    (window) =>
      window.layer === 0 &&
      (browserPid === undefined || window.pid === browserPid) &&
      sameFrame(window, frame),
  );
}

/** 判断帧能否证明标签位于某个唯一窗口内；屏幕原点不能证明 */
export function frameProvesPlacement(
  roster: readonly NativeWindowInfo[],
  frame: NativeWindowFrame | undefined,
  browserPid?: number,
): boolean {
  if (!frame || (frame.x === 0 && frame.y === 0) || browserPid === undefined) {
    return false;
  }
  return windowsAtFrame(roster, frame, browserPid).length === 1;
}

/** 原生窗口识别入参 */
export interface DetectRaisedWindowsInput {
  /** 当前屏幕窗口清单 */
  roster: readonly NativeWindowInfo[];
  /** 标签页窗口帧 */
  tabFrame?: NativeWindowFrame;
  /** 浏览器主进程 */
  browserPid?: number;
  /** 本次调用前已出现过的窗口 */
  seen: ReadonlySet<string>;
  /** 浏览器内各页面帧，用于排除普通弹出窗口 */
  pageFrames?: readonly NativeWindowFrame[];
  /** 标签页是否位于其窗口最前 */
  inFront: boolean;
}

/**
 * 计算本次调用新出现、可归属到标签页的原生窗口。
 * 只在标签位于窗口最前时归属；共享的弹出窗口不归属任何单个标签。
 */
export function detectRaisedWindows(input: DetectRaisedWindowsInput): NativeWindowInfo[] {
  if (!input.inFront || !input.tabFrame) {
    return [];
  }
  const matches = windowsAtFrame(input.roster, input.tabFrame, input.browserPid);
  if (matches.length !== 1) {
    return [];
  }
  const tab = matches[0];
  const raised = input.roster.filter((window) => {
    if (input.seen.has(window.id)) {
      return false;
    }
    if (window.pid !== tab.pid || window.alpha <= 0) {
      return false;
    }
    if (window.width < 2 || window.height < 2) {
      return false;
    }
    const overlaps =
      window.layer >= NATIVE_WINDOW_FLOATING_LAYER
        ? intersects(window, tab)
        : window.layer === 0 && within(window, tab);
    if (!overlaps) {
      return false;
    }
    // 与另一个浏览器普通窗口共享的弹出层无法归属到当前标签
    const shared = input.roster.some(
      (other) =>
        other.id !== tab.id &&
        other.id !== window.id &&
        other.pid === tab.pid &&
        other.layer === 0 &&
        other.alpha > 0 &&
        intersects(window, other),
    );
    return !shared;
  });
  if (!raised.some((window) => window.layer === 0)) {
    return raised;
  }
  // 普通窗口可能只是同浏览器的另一个页面；无法读取页面帧时不上报普通窗口
  if (!input.pageFrames) {
    return raised.filter((window) => window.layer !== 0);
  }
  return raised.filter(
    (window) =>
      window.layer !== 0 || !input.pageFrames?.some((frame) => sameFrame(window, frame)),
  );
}

/** 生成面向模型的原生窗口提示 */
export function formatNativeWindowNotice(window: NativeWindowInfo, previous: boolean): string {
  const kind = window.layer >= NATIVE_WINDOW_MENU_LAYER ? '菜单' : '浮层';
  const timing = previous ? '，上一步调用后出现' : '';
  const width = Math.round(window.width);
  const height = Math.round(window.height);
  return `浏览器弹出了原生${kind}窗口（id=${window.id}，尺寸=${width}x${height}${timing}）：页面无法操作它，请用 computer 工具定位。`;
}
