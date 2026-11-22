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

// 面板打开方式
type PanelKind = 'settings' | 'archive';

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
  reveal?: 'phase7RuntimeTools';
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
  const triggerClicked = await cdp.evalJs(`(() => {
    const candidates = [
      document.querySelector('.ref-global-search-btn'),
      ...document.querySelectorAll('.ref-agent-nav-item'),
      ...document.querySelectorAll('.ref-agent-sidebar-icon-btn'),
    ];
    const target = candidates.find((node) => {
      if (!node || node.getClientRects().length === 0) return false;
      const text = [
        node.textContent || '',
        node.getAttribute('aria-label') || '',
        node.getAttribute('title') || '',
      ].join(' ');
      return /搜索|search/i.test(text);
    });
    if (!target) return false;
    target.click();
    return true;
  })()`);
  if (triggerClicked !== true || !(await waitForSelector(cdp, '.ref-quick-open-row--action', 8000))) {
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
export async function preparePanel(cdp: CdpClient, spec: PanelSpec): Promise<void> {
  if (spec.kind === 'archive') {
    await openArchiveSearch(cdp);
  } else {
    if (!spec.nav) {
      throw new Error(`面板 ${spec.id} 缺少设置导航`);
    }
    await openSettingsNav(cdp, spec.nav);
    if (spec.tab === 'plan') {
      if (!(await waitForSelector(cdp, '[role="tab"]', 8000))) {
        throw new Error('设置页 tab 未渲染');
      }
      if (!(await clickSettingsTab(cdp, '计划|Plan'))) {
        throw new Error('计划与用量 tab 切换失败');
      }
    }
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
  }
  if (!(await waitForAllSelectors(cdp, spec.selectors, 15000))) {
    throw new Error(`面板 ${spec.id} 未渲染或不可见`);
  }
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
  if (!(await waitForSelector(cdp, '[role="tab"]', 8000))) {
    return { ok: false, reason: '通用设置 tab 未渲染' };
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
  if (!(await waitForSelector(cdp, '[role="tab"]', 8000))) {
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
    const roots = selectors.flatMap((selector) => [...document.querySelectorAll(selector)]);
    const visibleRoots = roots.filter((node) => node.getClientRects().length > 0);
    const headingSelector = 'h1,h2,h3:not(.ref-settings-provider-models-title),.ref-settings-agent-card-title,.ref-settings-usage-h2';
    const headings = visibleRoots.flatMap((root) =>
      [...root.querySelectorAll(headingSelector)]
        .filter((node) => node.getClientRects().length > 0)
        .map((node) => (node.textContent || '').trim())
        .filter(Boolean),
    );
    const textLength = visibleRoots.reduce(
      (total, root) => total + (root.textContent || '').replace(/\\s+/g, '').length,
      0,
    );
    const elementCount = visibleRoots.reduce(
      (total, root) => total + [...root.querySelectorAll('*')]
        .filter((node) => node.getClientRects().length > 0).length,
      0,
    );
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
    const styleRoot = visibleRoots[0] ?? roots[0] ?? null;
    return {
      id: ${JSON.stringify(spec.id)},
      theme: ${JSON.stringify(theme)},
      scheme: document.documentElement.getAttribute('data-color-scheme') || 'dark',
      visible: roots.length > 0 && visibleRoots.length === roots.length,
      textLength,
      elementCount,
      headings,
      background: styleRoot ? resolveBackground(styleRoot) : '',
      foreground: styleRoot ? getComputedStyle(styleRoot).color : '',
    };
  })()`);
  if (!raw || typeof raw !== 'object') {
    throw new Error(`面板 ${spec.id} 快照采集失败`);
  }
  return raw as PanelSnapshot;
}
