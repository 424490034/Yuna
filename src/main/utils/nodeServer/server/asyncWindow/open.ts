import { LogicFuncProps } from '../../router';
// info 类型仅编译期引入（会被擦除），实现体在 handler 内动态引入，避免 main ↔ nodeServer 模块循环
import type { AsyncWindowSurface } from '../../../routerWin/ide/asyncAppWindow';

/** async 窗口打开动作 */
export type AsyncWindowOpenAction =
  | 'newWindow'
  | 'newEditorWindow'
  | 'openOrFocusAgent'
  | 'openOrFocusEditor'
  | 'openBrowser'
  | 'openTerminal';

export type AsyncWindowOpenReq = {
  /** 打开动作 */
  action?: AsyncWindowOpenAction;
  /** 调用方窗口身份（URL query asyncWinId） */
  asyncWinId?: string;
  /** 独立终端窗口是否进入开始页 */
  startPage?: boolean;
};

export type AsyncWindowOpenResp = {
  ok: boolean;
  /** focused=复用聚焦 / created=新建 */
  action?: 'focused' | 'created';
  error?: string;
};

type Props = LogicFuncProps<AsyncWindowOpenReq, AsyncWindowOpenResp>;

/** 校验布局 surface 合法值（对齐 Async parseAppWindowSurface，仅 agent/editor） */
const parseLayoutSurface = (
  action: AsyncWindowOpenAction,
): AsyncWindowSurface | null => {
  if (action === 'openOrFocusAgent') return 'agent';
  if (action === 'openOrFocusEditor') return 'editor';
  return null;
};

/** async 独立窗口打开/聚焦入口 */
export default async function (props: Props): Promise<AsyncWindowOpenResp> {
  const body = props?.requestBody?.body ?? {};
  const action = body.action;
  const callerWinId = typeof body.asyncWinId === 'string' ? body.asyncWinId : '';
  if (!action || !callerWinId) {
    return { ok: false, error: 'invalid-params' };
  }
  // info 延迟加载窗口工厂，规避与 main.ts 的静态循环依赖
  const factory = await import('../../../routerWin/ide/asyncAppWindow');
  // info 宿主优先取注册表归属，未知窗口以调用方自身为宿主兜底
  const hostWinId = factory.resolveAsyncWindowHostId(callerWinId) ?? callerWinId;

  switch (action) {
    case 'newWindow':
      return { ok: true, action: factory.newAsyncAgentWindow(hostWinId) };
    case 'newEditorWindow':
      return { ok: true, action: factory.newAsyncEditorWindow(hostWinId) };
    case 'openBrowser':
      return { ok: true, action: factory.openAsyncBrowserWindow(hostWinId) };
    case 'openTerminal':
      return {
        ok: true,
        action: factory.openAsyncTerminalWindow(hostWinId, body.startPage === true),
      };
    default: {
      const surface = parseLayoutSurface(action);
      if (!surface) {
        return { ok: false, error: 'invalid-action' };
      }
      return {
        ok: true,
        action: factory.openOrFocusAsyncSurfaceWindow(surface, hostWinId, callerWinId),
      };
    }
  }
}
