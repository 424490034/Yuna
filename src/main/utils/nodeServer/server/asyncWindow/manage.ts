import { LogicFuncProps } from '../../router';
import {
  clearYunaQuitInProgress,
  markYunaQuitInProgress,
} from '../../../routerWin/ide/yunaQuitState';
// info 类型仅编译期引入（会被擦除），实现体在 handler 内动态引入，避免 main ↔ nodeServer 模块循环
import type { YunaWindowSurface } from '../../../routerWin/ide/yunaAppWindow';
// info 角标图标类型仅编译期引入，运行时经动态 import 获取 electron 模块
import type { NativeImage } from 'electron';

/** async 自窗口管理动作 */
export type YunaWindowManageAction =
  | 'close'
  | 'minimize'
  | 'toggleMaximize'
  | 'move'
  | 'toggleDevTools'
  | 'getState'
  | 'surfaceStatus'
  | 'quit'
  | 'setUnreadBadge';

export type YunaWindowManageReq = {
  /** 管理动作 */
  action?: YunaWindowManageAction;
  /** 调用方窗口身份（URL query yunaWinId） */
  yunaWinId?: string;
  /** surfaceStatus 查询的布局 surface（仅 agent/editor） */
  surface?: string;
  /** setUnreadBadge 目标未读数（应用级徽标 / win32 任务栏角标） */
  count?: number;
  /** move 动作的横向位移（CSS px） */
  dx?: number;
  /** move 动作的纵向位移（CSS px） */
  dy?: number;
};

export type YunaWindowManageResp = {
  ok: boolean;
  /** toggleMaximize/getState 返回当前是否最大化 */
  maximized?: boolean;
  /** surfaceStatus 返回同宿主同 surface 布局窗口是否存在 */
  exists?: boolean;
  error?: string;
};

/** 窗口边界（与 Electron Rectangle 同形） */
export interface YunaWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 计算窗口平移后的新边界（保留宽高，位移取整）
 *
 * @param bounds 当前窗口边界
 * @param dx 横向位移
 * @param dy 纵向位移
 * @returns 平移后的窗口边界
 */
export const computeMovedWindowBounds = (
  bounds: YunaWindowBounds,
  dx: number,
  dy: number,
): YunaWindowBounds => ({
  ...bounds,
  x: Math.round(bounds.x + dx),
  y: Math.round(bounds.y + dy),
});

type Props = LogicFuncProps<YunaWindowManageReq, YunaWindowManageResp>;

/**
 * 校验 surface 查询参数合法值（仅布局 surface：agent/editor）。
 * Harness 不是布局窗口（不参与 surfaceStatus 的布局存在性查询），故不放行。
 */
const parseLayoutSurface = (surface: unknown): YunaWindowSurface | null =>
  surface === 'agent' || surface === 'editor' ? surface : null;

/** Windows 任务栏未读角标 SVG 文本：红圆白边 + 白色粗体数字（99+ 封顶，字号按位数 78/66/54） */
export const buildWindowsUnreadOverlaySvg = (count: number): string => {
  // 99 以上统一显示 99+，避免角标过宽
  const label = count > 99 ? '99+' : String(count);
  // 字号随位数递减，保证两位/三位数字均可容纳
  const fontSize = label.length >= 3 ? 54 : label.length === 2 ? 66 : 78;
  // 结构：外圈红圆 + 白描边内圈 + 居中白色粗体数字
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <circle cx="160" cy="96" r="92" fill="#ef4444"/>
  <circle cx="160" cy="96" r="82" fill="#ef4444" stroke="white" stroke-width="14"/>
  <text x="160" y="118" text-anchor="middle" dominant-baseline="middle" font-family="Segoe UI, Arial, sans-serif" font-size="${fontSize}" font-weight="800" fill="white">${label}</text>
</svg>`;
};

/** 由未读数生成 Windows 任务栏角标原生图标（electron 动态引入，保持本文件无静态运行时依赖） */
const createWindowsUnreadOverlayIcon = async (count: number): Promise<NativeImage> => {
  const { nativeImage } = await import('electron');
  // SVG 以 data URL 形式交给 nativeImage 解码
  return nativeImage.createFromDataURL(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildWindowsUnreadOverlaySvg(count))}`);
};

/** async 自窗口管理入口（关闭/最小化/最大化切换/状态查询/surface 存在性查询） */
export default async function (props: Props): Promise<YunaWindowManageResp> {
  const body = props?.requestBody?.body ?? {};
  const action = body.action;
  const callerWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';
  if (!action || !callerWinId) {
    return { ok: false, error: 'invalid-params' };
  }
  // info IDE"退出"：仅关闭全部 IDE 体系窗口（注册表内 host/layout/browser/terminal），不退出平台宿主应用，不依赖调用方窗口注册
  if (action === 'quit') {
    const factory = await import('../../../routerWin/ide/yunaAppWindow');
    // info 标记 IDE 主动退出：平台主窗口已销毁而仅剩 IDE 窗口时，避免 window-all-closed 连带退出整个应用
    markYunaQuitInProgress();
    factory.closeAllYunaWindows();
    // info 平台主窗口仍存活时 window-all-closed 不会触发，延迟清除标记避免污染后续自然退出语义
    setTimeout(() => clearYunaQuitInProgress(), 500);
    return { ok: true };
  }
  // info 应用级未读徽标：win32 定位调用方窗口挂任务栏数字角标（查不到窗口回落徽标数），其余平台直接设置 dock 徽标数
  if (action === 'setUnreadBadge') {
    const count = Number(body.count ?? 0);
    // 未读数归一：NaN/负数归零，封顶 999
    const safeCount = Math.max(0, Math.min(999, Math.floor(Number.isFinite(count) ? count : 0)));
    const { app } = await import('electron');
    if (process.platform === 'win32') {
      // 延迟加载窗口工厂，规避与 main.ts 的静态循环依赖
      const factory = await import('../../../routerWin/ide/yunaAppWindow');
      const win = factory.getYunaWindowById(callerWinId);
      if (win) {
        // 有未读时挂数字角标，清零时移除
        win.setOverlayIcon(safeCount > 0 ? await createWindowsUnreadOverlayIcon(safeCount) : null, safeCount > 0 ? `${safeCount} 条未读` : '');
        return { ok: true };
      }
    }
    // 非 win32 或窗口未注册时回落应用级徽标数
    app.setBadgeCount(safeCount);
    return { ok: true };
  }
  // info 延迟加载窗口工厂，规避与 main.ts 的静态循环依赖
  const factory = await import('../../../routerWin/ide/yunaAppWindow');
  const win = factory.getYunaWindowById(callerWinId);
  if (!win) {
    return { ok: false, error: 'window-not-found' };
  }

  switch (action) {
    case 'close':
      win.close();
      return { ok: true };
    case 'minimize':
      win.minimize();
      return { ok: true };
    case 'toggleMaximize': {
      const maximized = win.isMaximized();
      if (maximized) {
        win.unmaximize();
      } else {
        win.maximize();
      }
      return { ok: true, maximized: !maximized };
    }
    case 'move': {
      // info 最大化 / 全屏态不响应拖动：保持系统窗口管理的既有语义，避免把铺满的窗口挪出屏幕
      if (win.isMaximized() || win.isFullScreen()) {
        return { ok: false, error: 'window-not-movable' };
      }
      const dx = Number(body.dx);
      const dy = Number(body.dy);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
        return { ok: false, error: 'invalid-offset' };
      }
      const boundedX = Math.max(-100000, Math.min(100000, dx));
      const boundedY = Math.max(-100000, Math.min(100000, dy));
      win.setBounds(computeMovedWindowBounds(win.getBounds(), boundedX, boundedY));
      return { ok: true };
    }
    case 'getState':
      return { ok: true, maximized: win.isMaximized() };
    // info 开发者工具开关用 toggle 语义：openDevTools 无法关闭（与 edgeWebViewHost 教训一致）
    case 'toggleDevTools':
      win.webContents.toggleDevTools();
      return { ok: true };
    case 'surfaceStatus': {
      const surface = parseLayoutSurface(body.surface);
      if (!surface) {
        return { ok: false, error: 'invalid-surface' };
      }
      // info 查询同宿主下其他同 surface 布局窗口（排除调用方自身）
      const hostWinId = factory.resolveYunaWindowHostId(callerWinId) ?? callerWinId;
      return { ok: true, exists: factory.hasAsyncSurfaceWindow(surface, hostWinId, callerWinId) };
    }
    default:
      return { ok: false, error: 'invalid-action' };
  }
}
