import { LogicFuncProps } from '../../router';
// info 类型仅编译期引入（会被擦除），实现体在 handler 内动态引入，避免 main ↔ nodeServer 模块循环
import type { AsyncWindowSurface } from '../../../routerWin/ide/asyncAppWindow';

/** async 自窗口管理动作 */
export type AsyncWindowManageAction =
  | 'close'
  | 'minimize'
  | 'toggleMaximize'
  | 'getState'
  | 'surfaceStatus'
  | 'quit'
  | 'setUnreadBadge';

export type AsyncWindowManageReq = {
  /** 管理动作 */
  action?: AsyncWindowManageAction;
  /** 调用方窗口身份（URL query asyncWinId） */
  asyncWinId?: string;
  /** surfaceStatus 查询的布局 surface（仅 agent/editor） */
  surface?: string;
  /** setUnreadBadge 目标未读数（应用级徽标） */
  count?: number;
};

export type AsyncWindowManageResp = {
  ok: boolean;
  /** toggleMaximize/getState 返回当前是否最大化 */
  maximized?: boolean;
  /** surfaceStatus 返回同宿主同 surface 布局窗口是否存在 */
  exists?: boolean;
  error?: string;
};

type Props = LogicFuncProps<AsyncWindowManageReq, AsyncWindowManageResp>;

/** 校验 surface 查询参数合法值（仅 agent/editor） */
const parseLayoutSurface = (surface: unknown): AsyncWindowSurface | null =>
  surface === 'agent' || surface === 'editor' ? surface : null;

/** async 自窗口管理入口（关闭/最小化/最大化切换/状态查询/surface 存在性查询） */
export default async function (props: Props): Promise<AsyncWindowManageResp> {
  const body = props?.requestBody?.body ?? {};
  const action = body.action;
  const callerWinId = typeof body.asyncWinId === 'string' ? body.asyncWinId : '';
  if (!action || !callerWinId) {
    return { ok: false, error: 'invalid-params' };
  }
  // info 退出宿主应用不依赖调用方窗口注册，先行处理
  if (action === 'quit') {
    const { app } = await import('electron');
    app.quit();
    return { ok: true };
  }
  // info 应用级未读徽标（macOS dock；Windows 无原生徽标时 setBadgeCount 无副作用），不依赖调用方窗口注册，先行处理
  if (action === 'setUnreadBadge') {
    const { app } = await import('electron');
    const count = Number(body.count ?? 0);
    app.setBadgeCount(Number.isFinite(count) ? count : 0);
    return { ok: true };
  }
  // info 延迟加载窗口工厂，规避与 main.ts 的静态循环依赖
  const factory = await import('../../../routerWin/ide/asyncAppWindow');
  const win = factory.getAsyncWindowById(callerWinId);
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
    case 'getState':
      return { ok: true, maximized: win.isMaximized() };
    case 'surfaceStatus': {
      const surface = parseLayoutSurface(body.surface);
      if (!surface) {
        return { ok: false, error: 'invalid-surface' };
      }
      // info 查询同宿主下其他同 surface 布局窗口（排除调用方自身）
      const hostWinId = factory.resolveAsyncWindowHostId(callerWinId) ?? callerWinId;
      return { ok: true, exists: factory.hasAsyncSurfaceWindow(surface, hostWinId, callerWinId) };
    }
    default:
      return { ok: false, error: 'invalid-action' };
  }
}
