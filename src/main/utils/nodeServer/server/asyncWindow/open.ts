import { LogicFuncProps } from '../../router';
// info 类型仅编译期引入（会被擦除），实现体在 handler 内动态引入，避免 main ↔ nodeServer 模块循环
import type { YunaWindowSurface } from '../../../routerWin/ide/yunaAppWindow';

/** async 窗口打开动作 */
export type YunaWindowOpenAction =
  | 'newWindow'
  | 'newEditorWindow'
  | 'openOrFocusAgent'
  | 'openOrFocusEditor'
  | 'openBrowser'
  | 'openTerminal';

export type YunaWindowOpenReq = {
  /** 打开动作 */
  action?: YunaWindowOpenAction;
  /** 调用方窗口身份（URL query yunaWinId） */
  yunaWinId?: string;
  /** 独立终端窗口是否进入开始页 */
  startPage?: boolean;
};

export type YunaWindowOpenResp = {
  ok: boolean;
  /** focused=复用聚焦 / created=新建 */
  action?: 'focused' | 'created';
  error?: string;
};

type Props = LogicFuncProps<YunaWindowOpenReq, YunaWindowOpenResp>;

/** 校验布局 surface 合法值（仅 agent/editor） */
const parseLayoutSurface = (
  action: YunaWindowOpenAction,
): YunaWindowSurface | null => {
  if (action === 'openOrFocusAgent') return 'agent';
  if (action === 'openOrFocusEditor') return 'editor';
  return null;
};

/** async 独立窗口打开/聚焦入口 */
export default async function (props: Props): Promise<YunaWindowOpenResp> {
  const body = props?.requestBody?.body ?? {};
  const action = body.action;
  const callerWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';
  if (!action || !callerWinId) {
    return { ok: false, error: 'invalid-params' };
  }
  // info 延迟加载窗口工厂，规避与 main.ts 的静态循环依赖
  const factory = await import('../../../routerWin/ide/yunaAppWindow');
  // info 宿主优先取注册表归属，未知窗口以调用方自身为宿主兜底
  const hostWinId = factory.resolveYunaWindowHostId(callerWinId) ?? callerWinId;

  switch (action) {
    case 'newWindow':
      return { ok: true, action: factory.newAsyncAgentWindow(hostWinId) };
    case 'newEditorWindow':
      return { ok: true, action: factory.newAsyncEditorWindow(hostWinId) };
    case 'openBrowser': {
      // info 启动重放：打开浏览器窗口前应用持久化会话配置（UA/代理/附加头/追踪拦截），
      // info 否则应用重启或窗口重开后配置不生效，直到用户重新保存设置
      try {
        const [{ default: Store }, { StoreStorageKey }, session] = await Promise.all([
          import('electron-store'),
          import('../../../../consts'),
          import('../asyncBrowser/session'),
        ]);
        const store = new Store();
        // info per-host 配置优先（AI setConfig 按宿主隔离写），legacy 全局 key 兜底
        const perHostConfig = store.get(
          `${StoreStorageKey.YunaBrowserConfigStore}:${hostWinId}`,
        ) as Record<string, unknown> | undefined;
        const config =
          perHostConfig ??
          (store.get(
            StoreStorageKey.YunaBrowserConfigStore,
          ) as Record<string, unknown> | undefined);
        await session.applyBrowserSessionConfig(
          config ?? {},
          session.buildBrowserPartition(hostWinId),
        );
      } catch (error) {
        // info 重放失败不阻断窗口打开（无配置/存储异常时使用分区默认行为）
        void error;
      }
      return { ok: true, action: factory.openYunaBrowserWindow(hostWinId) };
    }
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
