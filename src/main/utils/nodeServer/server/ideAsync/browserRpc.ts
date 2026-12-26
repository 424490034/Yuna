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

/** 打开设置页导航白名单（与渲染层 ALL_SETTINGS_NAV_IDS 的 16 项一级导航同步） */
const SETTINGS_NAV_WHITELIST = new Set([
  'general',
  'knowledge',
  'models',
  'agents',
  'agentPresets',
  'scheduler',
  'search',
  'marketplace',
  'ecosystem',
  'externalCalls',
  'tools',
  'localModels',
  'pet',
  'persona',
  'diagnostics',
  'sessionTransfer',
  'phase7',
]);

/** 打开设置页 tab 白名单（与渲染层 SettingsNavTabId 同步，仅接受 `?tab=` 深链） */
const SETTINGS_NAV_TAB_WHITELIST = new Set([
  'preferences',
  'appearance',
  'editor',
  'autoUpdate',
  'models',
  'modelPricing',
  'plan',
  'agents',
  'prompts',
  'team',
  'bots',
  'search',
  'browser',
  'indexing',
  'codeCli',
  'languageServers',
  'sources',
]);

/** 设置页导航目标（一级导航 + 可选的聚合面板 tab） */
type SettingsNavTarget = {
  /** 一级导航 id */
  nav: string;
  /** 聚合面板初始 tab */
  tab?: string;
};

/** 旧导航 id → 新一级导航 + tab（重定向期兼容历史调用方，映射口径与渲染层重定向表一致） */
const LEGACY_SETTINGS_NAV_REDIRECT: Record<string, SettingsNavTarget> = {
  appearance: { nav: 'general', tab: 'appearance' },
  editor: { nav: 'general', tab: 'editor' },
  autoUpdate: { nav: 'general', tab: 'autoUpdate' },
  plan: { nav: 'models', tab: 'plan' },
  prompts: { nav: 'agents', tab: 'prompts' },
  team: { nav: 'agents', tab: 'team' },
  bots: { nav: 'agents', tab: 'bots' },
  browser: { nav: 'search', tab: 'browser' },
  indexing: { nav: 'search', tab: 'indexing' },
  codeCli: { nav: 'tools', tab: 'codeCli' },
  languageServers: { nav: 'tools', tab: 'languageServers' },
  capabilities: { nav: 'ecosystem', tab: 'sources' },
};

/** 拆分导航参数：支持 `id?tab=xxx` 深链，非法 tab 直接丢弃 */
function parseNavParam(raw: string): { id: string; tab?: string } {
  // info 查询参数分隔位置（无查询串直接返回导航 id）
  const separator = raw.indexOf('?');
  if (separator < 0) {
    return { id: raw.trim() };
  }
  // info 一级导航 id
  const id = raw.slice(0, separator).trim();
  // info 查询串（仅识别 tab 参数）
  const query = raw.slice(separator + 1);
  // info 显式 tab（合法性由调用方白名单校验）
  const tab = new URLSearchParams(query).get('tab')?.trim() ?? '';
  return tab ? { id, tab } : { id };
}

/** 组装导航参数：有 tab 时编码为 `nav?tab=xxx` 供渲染层解析 */
function buildNavParam(nav: string, tab?: string): string {
  return tab ? `${nav}?tab=${tab}` : nav;
}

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
      // info 旧导航 id 先经重定向映射归一为新一级导航与 tab，再分别过白名单
      // info 拆分导航 id 与显式 tab（原型键不会命中重定向表）
      const parsed = parseNavParam(typeof args[0] === 'string' ? args[0] : 'general');
      // info 旧导航重定向目标（仅自有键命中）
      const legacy = Object.hasOwn(LEGACY_SETTINGS_NAV_REDIRECT, parsed.id)
        ? LEGACY_SETTINGS_NAV_REDIRECT[parsed.id]
        : undefined;
      // info 归一后的一级导航
      const nav = legacy?.nav ?? parsed.id;
      // info 归一后的 tab（旧导航缺省 tab 优先于显式参数）
      const tab = legacy?.tab ?? parsed.tab;
      if (!SETTINGS_NAV_WHITELIST.has(nav)) {
        return { ok: false, error: 'invalid-nav' };
      }
      // info 仅保留白名单内的 tab，避免渲染层收到未知 tab
      const payload = tab && SETTINGS_NAV_TAB_WHITELIST.has(tab) ? buildNavParam(nav, tab) : nav;
      const sent = control.sendToHostWindow(hostKey, 'yuna-shell:openSettingsNav', payload);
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
    case 'getMetrics': {
      // info 指标回读：只返回计数、延迟与固定分类，不携带页面内容
      return { ok: true, metrics: control.getBrowserCommandMetrics() };
    }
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
