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
  /** 独立浏览器窗口的初始/目标 URL（已开窗时新增 tab） */
  url?: string;
  /** editor 窗口种子：初始挂载的工作区根或 .yuna-workspace 文件绝对路径（仅新建时生效） */
  projectPath?: string;
  /** editor 窗口种子：初始打开的文件绝对路径（仅新建时生效） */
  filePath?: string;
  /** 始终新建 editor 窗口（true=不复用聚焦已有窗口，保证种子必达；缺省保持复用聚焦语义） */
  create?: boolean;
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
    case 'newEditorWindow': {
      // info 可选种子（projectPath/filePath）：仅新建窗口时作为初始挂载，复用聚焦路径忽略
      const seed = {
        ...(typeof body.projectPath === 'string' && body.projectPath ? { projectPath: body.projectPath } : {}),
        ...(typeof body.filePath === 'string' && body.filePath ? { filePath: body.filePath } : {}),
      };
      // info create=true 始终新建：携带种子的打开动作要求种子必达，复用聚焦会丢弃种子
      if (body.create === true) {
        return { ok: true, action: factory.createAsyncEditorWindow(hostWinId, seed) };
      }
      return { ok: true, action: factory.newAsyncEditorWindow(hostWinId, seed) };
    }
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
      // info 可选 URL：新开窗口时作为初始 tab；窗口已开（focused）时派发 navigate 新增 tab
      const url = typeof body.url === 'string' && body.url.length > 0 ? body.url : undefined;
      const browserResult = factory.openYunaBrowserWindow(hostWinId, url);
      if (browserResult === 'focused' && url) {
        void import('../../../aiRuntime/ide/browser/browserControl').then(({ dispatchBrowserControl }) => {
          dispatchBrowserControl(hostWinId, { type: 'navigate', target: url, newTab: true });
        });
      }
      return {
        ok: true,
        action: browserResult,
      };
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
        // info 第三参数为调用方窗口 id：既做 exclude-self 判定，也作为 editor 窗口的工作区继承种子来源
        action: factory.openOrFocusAsyncSurfaceWindow(surface, hostWinId, callerWinId),
      };
    }
  }
}
