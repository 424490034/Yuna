// 面板操作与快照采集：通过 CDP 在 IDE 页面内打开关键面板并读取判定数据
import { type EffectiveTheme, type PanelSnapshot } from '../lib/ui-smoke-core';

// CDP 客户端最小接口
export interface CdpClient {
  // 执行页面表达式
  evalJs: (expression: string, timeoutMs?: number) => Promise<unknown>;
  // 点击选择器
  click: (selector: string) => Promise<boolean>;
  // 截图（可选）
  screenshot?: () => Promise<Buffer>;
  // 关闭连接
  close: () => void;
}

// 面板打开方式；chat 为对话流内可选面（错误气泡 / 流式尾部）
type PanelKind = 'settings' | 'archive' | 'editor-bottom' | 'editor-preview' | 'chat';

// 面板采集上下文：编辑器类面板需要的本地夹具
export interface PanelPrepareContext {
  // 打开终端所需的工作区根目录
  workspaceRoot: string;
  // 大文本预览文件绝对路径
  previewFileAbs: string;
}

// 关键面板定义
export interface PanelSpec {
  // 面板标识
  id: string;
  // 打开方式
  kind: PanelKind;
  // 设置页导航
  nav?: string;
  // 导航内的聚合 tab
  tab?: 'plan';
  // 快照根节点选择器
  selectors: string[];
  // 打开后需要的额外展开动作
  reveal?: 'phase7RuntimeTools' | 'ecosystemMcpTab';
  // 编辑器底部面板需要聚焦的视图 id
  viewId?: string;
  // 面板不可用时不判失败，仅记为 skipped（对话流内需实机触发的面）
  optional?: boolean;
  // 等待选择器可见的超时（可选面用较短超时避免长时间空等）
  timeoutMs?: number;
  // 对面板可见文本做敏感值泄漏扫描（MCP/审批脱敏展示）
  sensitiveScan?: boolean;
  // 需要保持唯一的文本节点选择器（卡片标题 / 字段标签重复检测）
  duplicateTextSelectors?: string[];
  // 采集后触发的刷新方式（settingsEvent：真实设置变更广播）
  refresh?: 'settingsEvent';
  // 采集后执行的交互动作（errorExpand：点击错误气泡折叠提示展开全文）
  interaction?: 'errorExpand';
  // 覆盖面标签（写入报告，便于定位本轮新增覆盖面）
  checks?: readonly string[];
}

// 本次冒烟覆盖的关键面板
export const PANEL_SPECS: readonly PanelSpec[] = [
  {
    id: 'provider',
    kind: 'settings',
    nav: 'models',
    selectors: ['.ref-settings-provider-groups'],
  },
  {
    id: 'observability',
    kind: 'settings',
    nav: 'models',
    tab: 'plan',
    selectors: [
      '[data-testid="settings-usage-ledger-card"]',
      '[data-testid="settings-approval-records-card"]',
    ],
  },
  {
    id: 'spotlight',
    kind: 'settings',
    nav: 'phase7',
    reveal: 'phase7RuntimeTools',
    selectors: ['[data-testid="settings-phase7-spotlight-card"]'],
  },
  {
    id: 'diagnostics',
    kind: 'settings',
    nav: 'diagnostics',
    selectors: [
      '[data-testid="settings-diagnostics-panel"]',
      '.ref-settings-perf',
    ],
  },
  {
    id: 'search',
    kind: 'settings',
    nav: 'search',
    selectors: [
      '[data-testid="settings-search-panel"]',
      '.ref-settings-search-field',
    ],
  },
  {
    id: 'knowledge',
    kind: 'settings',
    nav: 'knowledge',
    selectors: [
      '[data-testid="settings-knowledge-panel"]',
      '.ref-kb-layout',
    ],
  },
  {
    id: 'sessionTransfer',
    kind: 'settings',
    nav: 'sessionTransfer',
    selectors: [
      '[data-testid="settings-session-transfer-panel"]',
      '.ref-settings-session-transfer-fields',
    ],
  },
  {
    id: 'terminal',
    kind: 'editor-bottom',
    viewId: 'workbench.panel.terminal',
    selectors: [
      '[data-testid="editor-bottom-panel"]',
      '.ref-editor-terminal-tabs-scroll',
      '.pty-term-root',
    ],
  },
  {
    id: 'largePreview',
    kind: 'editor-preview',
    selectors: [
      '.ref-editor-md-preview-scroll',
      '.ref-editor-pane--md-preview',
    ],
  },
  {
    id: 'archive',
    kind: 'archive',
    selectors: ['.ref-archive-search'],
  },
];

// 主题切换结果
export interface ThemeSwitchResult {
  // 是否成功
  ok: boolean;
  // 失败原因
  reason?: string;
}

// 轮询间隔毫秒
const POLL_INTERVAL_MS = 500;

// 等待指定毫秒
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 判断选择器是否可见
export async function isSelectorVisible(cdp: CdpClient, selector: string): Promise<boolean> {
  const value = await cdp.evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    return !!el && el.getClientRects().length > 0;
  })()`);
  return value === true;
}

// 轮询页面表达式
export async function waitForCondition(
  cdp: CdpClient,
  expression: string,
  timeoutMs: number,
): Promise<boolean> {
  // 截止时间
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await cdp.evalJs(expression).catch(() => false);
    if (value === true) {
      return true;
    }
    await sleep(POLL_INTERVAL_MS);
  }
  return false;
}

// 等待选择器可见
export async function waitForSelector(
  cdp: CdpClient,
  selector: string,
  timeoutMs: number,
): Promise<boolean> {
  return waitForCondition(
    cdp,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      return !!el && el.getClientRects().length > 0;
    })()`,
    timeoutMs,
  );
}

// 等待所有选择器可见
export async function waitForAllSelectors(
  cdp: CdpClient,
  selectors: string[],
  timeoutMs: number,
): Promise<boolean> {
  return waitForCondition(
    cdp,
    `(${JSON.stringify(selectors)}).every((selector) => {
      const el = document.querySelector(selector);
      return !!el && el.getClientRects().length > 0;
    })`,
    timeoutMs,
  );
}

// 读取未渲染或不可见的选择器，用于失败定位
async function findMissingSelectors(cdp: CdpClient, selectors: string[]): Promise<string[]> {
  const value = await cdp.evalJs(`(() => ${JSON.stringify(selectors)}.filter((selector) => {
    const el = document.querySelector(selector);
    return !el || el.getClientRects().length === 0;
  }))()`);
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

// 打开设置页指定导航
export async function openSettingsNav(cdp: CdpClient, nav: string): Promise<void> {
  await cdp.evalJs(`window.dispatchEvent(new CustomEvent('yuna-shell:openSettings', {
    detail: { nav: ${JSON.stringify(nav)} },
  }))`);
}

// 点击当前导航内的聚合 tab
export async function clickSettingsTab(cdp: CdpClient, labelPattern: string): Promise<boolean> {
  const clicked = await cdp.evalJs(`(() => {
    const tabs = [...document.querySelectorAll('[role="tab"]')]
      .filter((node) => node.getClientRects().length > 0);
    const target = tabs.find((node) =>
      new RegExp(${JSON.stringify(labelPattern)}, 'i').test(node.textContent || ''),
    );
    if (!target) return false;
    target.click();
    return true;
  })()`);
  return clicked === true;
}

// 等待指定文案的可见 tab 渲染
export async function waitForTabLabel(
  cdp: CdpClient,
  labelPattern: string,
  timeoutMs: number,
): Promise<boolean> {
  return waitForCondition(
    cdp,
    `(() => {
      const tabs = [...document.querySelectorAll('[role="tab"]')]
        .filter((node) => node.getClientRects().length > 0);
      return tabs.some((node) =>
        new RegExp(${JSON.stringify(labelPattern)}, 'i').test(node.textContent || ''),
      );
    })()`,
    timeoutMs,
  );
}

// 关闭设置页
export async function closeSettings(cdp: CdpClient): Promise<void> {
  if (await isSelectorVisible(cdp, '.ref-settings-back-btn')) {
    await cdp.click('.ref-settings-back-btn');
    await waitForCondition(cdp, `!document.querySelector('.ref-settings-root')`, 5000);
  }
}

// 展开七期运行时工具区
async function revealRuntimeTools(cdp: CdpClient): Promise<boolean> {
  const clicked = await cdp.evalJs(`(() => {
    const buttons = [...document.querySelectorAll('.ref-settings-agent-card .ref-settings-agent-new-btn')]
      .filter((node) => node.getClientRects().length > 0);
    const target = buttons.find((node) => /展开|Expand/i.test(node.textContent || ''));
    if (!target) return false;
    target.click();
    return true;
  })()`);
  return clicked === true;
}

// 打开归档会话搜索面板
export async function openArchiveSearch(cdp: CdpClient): Promise<void> {
  await closeSettings(cdp);
  await cdp.evalJs(`window.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'p',
    code: 'KeyP',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  }))`);
  if (!(await waitForSelector(cdp, '.ref-quick-open-input', 8000))) {
    throw new Error('未找到快速打开输入框');
  }
  if (!(await waitForSelector(cdp, '.ref-quick-open-row--action', 8000))) {
    throw new Error('未找到快速打开中的归档搜索入口');
  }
  const rowClicked = await cdp.evalJs(`(() => {
    const rows = [...document.querySelectorAll('.ref-quick-open-row--action')]
      .filter((node) => node.getClientRects().length > 0);
    const target = rows.find((node) => /归档|Archived/i.test(node.textContent || ''))
      ?? rows[rows.length - 1];
    if (!target) return false;
    target.click();
    return true;
  })()`);
  if (rowClicked !== true || !(await waitForSelector(cdp, '.ref-archive-search', 8000))) {
    throw new Error('归档搜索面板未打开');
  }
}

// 打开指定面板
export async function preparePanel(
  cdp: CdpClient,
  spec: PanelSpec,
  context?: PanelPrepareContext,
): Promise<void> {
  if (spec.kind === 'chat') {
    // 对话流内面：关闭设置层后直接轮询目标选择器（是否出现由调用方按 optional 处理）
    await closeSettings(cdp);
  } else if (spec.kind === 'archive') {
    await openArchiveSearch(cdp);
  } else if (spec.kind === 'editor-bottom') {
    await openEditorBottomPanel(cdp, spec, context);
  } else if (spec.kind === 'editor-preview') {
    await openEditorPreview(cdp, context);
  } else {
    if (!spec.nav) {
      throw new Error(`面板 ${spec.id} 缺少设置导航`);
    }
    // 带 tab 时使用深链直达，避免面板切换动画期间点击丢失
    const navRequest = spec.tab ? `${spec.nav}?tab=${spec.tab}` : spec.nav;
    await openSettingsNav(cdp, navRequest);
    if (spec.reveal === 'phase7RuntimeTools') {
      const revealReady = await waitForCondition(
        cdp,
        `(() => {
          const buttons = [...document.querySelectorAll('.ref-settings-agent-card .ref-settings-agent-new-btn')]
            .filter((node) => node.getClientRects().length > 0);
          return buttons.some((node) => /展开|Expand/i.test(node.textContent || ''));
        })()`,
        8000,
      );
      if (!revealReady) {
        throw new Error('七期运行时工具区未渲染');
      }
      if (!(await revealRuntimeTools(cdp))) {
        throw new Error('七期运行时工具区展开失败');
      }
    }
    if (spec.reveal === 'ecosystemMcpTab') {
      // info 生态页 MCP tab 无深链白名单，需在面板内点击 MCP tab
      if (!(await waitForTabLabel(cdp, '^MCP$', 10000))) {
        throw new Error('生态页 MCP tab 未渲染');
      }
      if (!(await clickSettingsTab(cdp, '^MCP$'))) {
        throw new Error('生态页 MCP tab 切换失败');
      }
    }
  }
  if (!(await waitForAllSelectors(cdp, spec.selectors, spec.timeoutMs ?? 20000))) {
    // 缺失选择器定位，便于按面板与选择器排查
    const missing = await findMissingSelectors(cdp, spec.selectors).catch(() => []);
    const detail = missing.length > 0 ? `：缺失/隐藏选择器 ${missing.join('、')}` : '';
    throw new Error(`面板 ${spec.id} 未渲染或不可见${detail}`);
  }
}

// 读取页面表达式返回的对象
function readEvalRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

// 打开编辑器底部终端面板（依赖开发态调试钩子）
async function openEditorBottomPanel(
  cdp: CdpClient,
  spec: PanelSpec,
  context?: PanelPrepareContext,
): Promise<void> {
  await closeSettings(cdp);
  if (!context?.workspaceRoot) {
    throw new Error(`面板 ${spec.id} 缺少工作区夹具`);
  }
  const value = await cdp.evalJs(`(async () => {
    const debug = window.__yunaExtSyncDebug;
    if (!debug || !debug.app || !debug.views) {
      return { ok: false, reason: '开发态调试钩子不可用' };
    }
    if (!debug.app.getWorkspaceRoot()) {
      const opened = await debug.app.openWorkspace(${JSON.stringify(context.workspaceRoot)});
      if (opened !== true) {
        return { ok: false, reason: '工作区夹具打开失败' };
      }
    }
    debug.app.ensureEditorLayout();
    debug.app.setBottomPanelVisible(true);
    try {
      await debug.views.openView(${JSON.stringify(spec.viewId ?? '')}, true);
    } catch {
      /* 视图服务未就绪时由底部面板默认 tab 兜底 */
    }
    return { ok: true };
  })()`, 60000);
  const result = readEvalRecord(value);
  if (result?.ok !== true) {
    const reason = typeof result?.reason === 'string' ? result.reason : '终端面板打开失败';
    throw new Error(reason);
  }
  // 等待底部面板挂载后再切到终端页，避免点击丢失
  if (!(await waitForSelector(cdp, '[data-testid="editor-bottom-panel"]', 15000))) {
    throw new Error('终端底部面板未挂载');
  }
  await cdp.evalJs(`(() => {
    const tabs = [...document.querySelectorAll('.ref-editor-terminal-tab-main')]
      .filter((node) => node.getClientRects().length > 0);
    const target = tabs.find((node) => /终端|Terminal/i.test(node.textContent || ''));
    target?.click();
    return true;
  })()`);
}

// 打开大文本 Markdown 预览（依赖开发态调试钩子）
async function openEditorPreview(cdp: CdpClient, context?: PanelPrepareContext): Promise<void> {
  await closeSettings(cdp);
  if (!context?.previewFileAbs) {
    throw new Error('大文本预览缺少夹具文件');
  }
  const opened = await cdp.evalJs(`(async () => {
    const debug = window.__yunaExtSyncDebug;
    if (!debug || !debug.save) {
      return false;
    }
    return debug.save.openDocument(${JSON.stringify(context.previewFileAbs)});
  })()`);
  if (opened !== true) {
    throw new Error('大文本预览文件打开失败');
  }
  // 聚焦预览标签，确保预览模式按钮与预览区挂载在焦点组
  await cdp.evalJs(`(() => {
    const tabs = [...document.querySelectorAll('.ref-tab-item')]
      .filter((node) => node.getClientRects().length > 0);
    const target = tabs.find((node) => /large-preview/i.test(node.textContent || ''));
    (target ?? document.querySelector('.ref-tab-item.is-active'))?.querySelector('.ref-tab-main')?.click();
    return true;
  })()`);
  if (await waitForSelector(cdp, '.ref-editor-md-preview-scroll', 15000)) {
    return;
  }
  // 非计划文档默认源码：点击预览按钮兜底
  await cdp.evalJs(`(() => {
    const buttons = [...document.querySelectorAll('.ref-editor-md-mode-btn')]
      .filter((node) => node.getClientRects().length > 0);
    const target = buttons.find((node) => /预览|Preview/i.test(node.textContent || '')) ?? buttons[1];
    target?.click();
    return true;
  })()`);
  if (!(await waitForSelector(cdp, '.ref-editor-md-preview-scroll', 15000))) {
    throw new Error('大文本预览未渲染');
  }
}

// 面板采集后的清理，避免浮层影响下一轮主题
export async function cleanupPanel(cdp: CdpClient, spec: PanelSpec): Promise<void> {
  if (spec.kind === 'editor-bottom') {
    await cdp.evalJs(`(() => {
      window.__yunaExtSyncDebug?.app?.setBottomPanelVisible(false);
      return true;
    })()`);
    await waitForCondition(
      cdp,
      `(() => {
        const panel = document.querySelector('[data-testid="editor-bottom-panel"]');
        return !panel || panel.getClientRects().length === 0;
      })()`,
      5000,
    );
    return;
  }
  if (spec.kind !== 'archive') {
    return;
  }
  await cdp.evalJs(`(() => {
    const root = document.querySelector('.ref-archive-search');
    root?.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    }));
    return true;
  })()`);
  await waitForCondition(cdp, `!document.querySelector('.ref-archive-search')`, 5000);
}

// 读取页面当前主题
export async function readScheme(cdp: CdpClient): Promise<string> {
  const value = await cdp.evalJs(
    `document.documentElement.getAttribute('data-color-scheme') || 'dark'`,
  );
  return typeof value === 'string' ? value : 'dark';
}

// 读取本地保存的主题模式
export async function readStoredColorMode(cdp: CdpClient): Promise<string> {
  const value = await cdp.evalJs(
    `window.localStorage.getItem('yuna:color-mode-v1') || 'system'`,
  );
  return typeof value === 'string' ? value : 'system';
}

// 切换到指定主题，失败返回原因
export async function ensureTheme(
  cdp: CdpClient,
  theme: EffectiveTheme,
): Promise<ThemeSwitchResult> {
  if ((await readScheme(cdp)) === theme) {
    return { ok: true };
  }
  await openSettingsNav(cdp, 'general');
  if (!(await waitForSelector(cdp, '.ref-settings-root', 8000))) {
    return { ok: false, reason: '设置页未打开' };
  }
  if (!(await waitForTabLabel(cdp, '外观|Appearance', 12000))) {
    return { ok: false, reason: '外观 tab 未渲染' };
  }
  if (!(await clickSettingsTab(cdp, '外观|Appearance'))) {
    return { ok: false, reason: '外观 tab 切换失败' };
  }
  if (!(await waitForSelector(cdp, '.ref-appearance-seg-btn', 8000))) {
    return { ok: false, reason: '外观主题控件不可见' };
  }
  // 明暗按钮索引：0=浅色，1=深色
  const index = theme === 'light' ? 0 : 1;
  const clicked = await cdp.evalJs(`(() => {
    const buttons = [...document.querySelectorAll('.ref-appearance-seg-btn')]
      .filter((node) => node.getClientRects().length > 0);
    const target = buttons[${index}];
    if (!target) return false;
    target.click();
    return true;
  })()`);
  if (clicked !== true) {
    return { ok: false, reason: '主题按钮缺失' };
  }
  const switched = await waitForCondition(
    cdp,
    `document.documentElement.getAttribute('data-color-scheme') === ${JSON.stringify(theme)}`,
    8000,
  );
  return switched ? { ok: true } : { ok: false, reason: '主题切换未生效' };
}

// 还原本地主题模式
export async function restoreColorMode(cdp: CdpClient, mode: string): Promise<void> {
  if (mode !== 'light' && mode !== 'dark' && mode !== 'system') {
    return;
  }
  await openSettingsNav(cdp, 'general');
  if (!(await waitForTabLabel(cdp, '外观|Appearance', 12000))) {
    return;
  }
  if (!(await clickSettingsTab(cdp, '外观|Appearance'))) {
    return;
  }
  if (!(await waitForSelector(cdp, '.ref-appearance-seg-btn', 8000))) {
    return;
  }
  const index = mode === 'light' ? 0 : mode === 'dark' ? 1 : 2;
  await cdp.evalJs(`(() => {
    const buttons = [...document.querySelectorAll('.ref-appearance-seg-btn')]
      .filter((node) => node.getClientRects().length > 0);
    buttons[${index}]?.click();
    return true;
  })()`);
  await sleep(500);
}

// 采集面板快照
export async function capturePanel(
  cdp: CdpClient,
  spec: PanelSpec,
  theme: EffectiveTheme,
): Promise<PanelSnapshot> {
  const raw = await cdp.evalJs(`(() => {
    const selectors = ${JSON.stringify(spec.selectors)};
    // 对话流面只取最后一个匹配根，避免多条历史消息互相触发重复标题误判
    const useLastRoot = ${spec.kind === 'chat'};
    const roots = [...new Set(selectors.flatMap((selector) => [...document.querySelectorAll(selector)]))];
    const visibleRoots = roots.filter((node) => node.getClientRects().length > 0);
    const outerRoots = visibleRoots.filter(
      (root) => !visibleRoots.some((other) => other !== root && other.contains(root)),
    );
    const scopeRoots = useLastRoot && outerRoots.length > 0 ? [outerRoots[outerRoots.length - 1]] : outerRoots;
    const scopedElements = new Set();
    for (const root of scopeRoots) {
      scopedElements.add(root);
      for (const node of root.querySelectorAll('*')) {
        scopedElements.add(node);
      }
    }
    const visibleElements = [...scopedElements].filter((node) => node.getClientRects().length > 0);
    const headingSelector = 'h1,h2,h3:not(.ref-settings-provider-models-title),.ref-settings-agent-card-title,.ref-settings-usage-h2,.ref-settings-perf-subtitle';
    const headings = visibleElements
      .filter((node) => node.matches(headingSelector))
      .map((node) => (node.textContent || '').trim())
      .filter(Boolean);
    const testIds = visibleElements
      .filter((node) => node.hasAttribute('data-testid'))
      .map((node) => node.getAttribute('data-testid') || '')
      .filter(Boolean);
    const textLength = scopeRoots.reduce(
      (total, root) => total + (root.textContent || '').replace(/\\s+/g, '').length,
      0,
    );
    const elementCount = scopeRoots.reduce(
      (total, root) => total + [...root.querySelectorAll('*')]
        .filter((node) => node.getClientRects().length > 0).length,
      0,
    );
    const isClipped = (node) => {
      if (node.children.length > 0) {
        return false;
      }
      const text = (node.textContent || '').trim();
      if (!text || node.getClientRects().length === 0) {
        return false;
      }
      const style = getComputedStyle(node);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        return false;
      }
      if (style.overflowY !== 'hidden' && style.overflowY !== 'clip') {
        return false;
      }
      if (style.textOverflow === 'ellipsis' || style.whiteSpace === 'nowrap') {
        return false;
      }
      if ((style.webkitLineClamp || '') !== '') {
        return false;
      }
      return node.scrollHeight > node.clientHeight + 4;
    };
    const clippedCount = visibleElements.filter(isClipped).length;
    const resolveBackground = (node) => {
      let current = node;
      while (current) {
        const background = getComputedStyle(current).backgroundColor;
        if (background && background !== 'transparent' && background !== 'rgba(0, 0, 0, 0)') {
          return background;
        }
        current = current.parentElement;
      }
      return '';
    };
    const styleRoot = scopeRoots[0] ?? visibleRoots[0] ?? roots[0] ?? null;
    return {
      id: ${JSON.stringify(spec.id)},
      theme: ${JSON.stringify(theme)},
      scheme: document.documentElement.getAttribute('data-color-scheme') || 'dark',
      visible: useLastRoot
        ? scopeRoots.length > 0
        : roots.length > 0 && visibleRoots.length === roots.length,
      textLength,
      elementCount,
      headings,
      testIds,
      clippedCount,
      background: styleRoot ? resolveBackground(styleRoot) : '',
      foreground: styleRoot ? getComputedStyle(styleRoot).color : '',
    };
  })()`);
  if (!raw || typeof raw !== 'object') {
    throw new Error(`面板 ${spec.id} 快照采集失败`);
  }
  return raw as PanelSnapshot;
}
