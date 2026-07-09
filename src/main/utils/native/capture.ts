import { getNative } from '../desktopWindow';

// info 截图结果类型
export type CaptureScreenResult = {
  data: Buffer;
  width: number;
  height: number;
  colorSpace: string;
  mapped: boolean;
};

// info 截图选项类型
export type CaptureScreenOptions = {
  width?: number;
  height?: number;
  format?: 'png' | 'jpeg';
  quality?: number;
  toneMap?: boolean;
  preferWGC?: boolean;
  exposure?: number;
  algorithm?: 'reinhard' | 'aces' | 'hable';
  wgcAllowBGRAFallback?: boolean;
  boundsX?: number;
  boundsY?: number;
  boundsW?: number;
  boundsH?: number;
};

// info 枚举窗口原始矩形类型
export type RawWindowRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
  tool?: boolean;
  title?: string;
  cls?: string;
  app?: boolean;
};

// info 枚举窗口边界选项类型
export type EnumerateWindowsBounds = {
  boundsX: number;
  boundsY: number;
  boundsW: number;
  boundsH: number;
};

// info 原生模块类型
type CaptureNativeModule = {
  captureScreen?: (
    displayId: number,
    opts?: CaptureScreenOptions,
  ) => CaptureScreenResult | null;
  enumerateWindows?: (
    displayId?: number,
    bounds?: EnumerateWindowsBounds,
  ) => RawWindowRect[];
};

// info 获取原生截图模块(含存在性校验)
function getCaptureNative(): CaptureNativeModule | null {
  try {
    const m = getNative() as unknown as CaptureNativeModule;
    if (
      m &&
      (typeof m.captureScreen === 'function' ||
        typeof m.enumerateWindows === 'function')
    ) {
      return m as unknown as NonNullable<CaptureNativeModule>;
    }
  } catch {
    void 0;
  }
  return null;
}

// info 截取指定显示器屏幕
export function captureScreen(
  displayId: number,
  options?: CaptureScreenOptions,
): CaptureScreenResult | null {
  const nativeCap = getCaptureNative();
  if (!nativeCap || typeof nativeCap.captureScreen !== 'function') {
    return null;
  }
  try {
    return nativeCap.captureScreen(displayId, options);
  } catch {
    return null;
  }
}

// info 枚举指定显示器上的窗口
export function enumerateWindows(
  displayId?: number,
  bounds?: EnumerateWindowsBounds,
): RawWindowRect[] {
  const nativeCap = getCaptureNative();
  if (!nativeCap || typeof nativeCap.enumerateWindows !== 'function') {
    return [];
  }
  try {
    const arr = nativeCap.enumerateWindows(displayId, bounds);
    if (Array.isArray(arr)) {
      return arr;
    }
    return [];
  } catch {
    return [];
  }
}
