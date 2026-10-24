import type { LogicFuncProps } from '../../router';

export type IdeBrowserRpcReq = {
  /** 浏览器联动动作（requestOpenSettings/commandResult） */
  action?: string;
  /** 动作参数 */
  args?: unknown[];
  /** 调用方窗口身份（URL query yunaWinId） */
  yunaWinId?: string;
};

export type IdeBrowserRpcResp = Record<string, unknown>;

type Props = LogicFuncProps<IdeBrowserRpcReq, IdeBrowserRpcResp>;

/** 打开设置页导航白名单校验 */
const SETTINGS_NAV_WHITELIST = new Set([
  'general',
  'appearance',
  'browser',
  'terminal',
  'mcp',
  'ecosystem',
  'about',
]);

/** /ide/browser/rpc 入口：独立浏览器窗口 → 宿主窗口的跨窗口联动 */
export default async function (props: Props): Promise<IdeBrowserRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  const callerWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';
  const args = Array.isArray(body.args) ? body.args : [];
  if (!action || !callerWinId) {
    return { ok: false, error: 'invalid-params' };
  }

  // info 延迟加载控制中枢与窗口工厂，规避 main ↔ nodeServer 静态循环依赖
  const [control, factory] = await Promise.all([
    import('../../../aiRuntime/ide/browser/browserControl'),
    import('../../../routerWin/ide/yunaAppWindow'),
  ]);
  const hostKey = factory.resolveYunaWindowHostId(callerWinId) ?? callerWinId;

  switch (action) {
    case 'requestOpenSettings': {
      // info 通知宿主窗口打开设置页（渲染层 subscribeOpenSettingsNav 消费）并前置宿主
      const nav = typeof args[0] === 'string' ? args[0] : 'general';
      if (!SETTINGS_NAV_WHITELIST.has(nav)) {
        return { ok: false, error: 'invalid-nav' };
      }
      const sent = control.sendToHostWindow(hostKey, 'yuna-shell:openSettingsNav', nav);
      const win = factory.getYunaWindowById(hostKey);
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) {
          win.restore();
        }
        win.show();
        win.focus();
      }
      return { ok: sent };
    }
    case 'commandResult':
      return { ok: control.resolveBrowserCommandResult(args[0] as Record<string, unknown>) };
    case 'getActiveTabInfo': {
      // info @Browser 引用：向独立浏览器窗口查询活动标签页信息（复用控制命令回执通道）
      const result = await control.awaitBrowserCommandResult(hostKey, { type: 'getActiveTab' }, 5000);
      if (!result.ok) {
        return { ok: false, error: result.error ?? 'browser-unavailable' };
      }
      return { ok: true, tab: result.result };
    }
    case 'getPartition': {
      // info 分区按宿主隔离：渲染层 webview 创建前经此获取宿主专属分区名
      const { buildBrowserPartition } = await import('../asyncBrowser/session');
      return { ok: true, partition: buildBrowserPartition(hostKey) };
    }
    case 'composerAppendDraft': {
      // info 浏览器窗口草稿注入宿主窗口输入框（渲染层 subscribeComposerAppendDraft 消费）
      const payload = (args[0] ?? {}) as Record<string, unknown>;
      const text = typeof payload.text === 'string' ? payload.text.trim() : '';
      if (!text) {
        return { ok: false, error: 'empty-draft' };
      }
      const sent = control.sendToHostWindow(hostKey, 'yuna-shell:composerAppendDraft', { text });
      return { ok: sent };
    }
    default:
      return { ok: false, error: `unknown-browser-action: ${action}` };
  }
}
