/**
 * dshThemeHostApply — DSH 主题令牌到宿主外观的呈现桥（渲染层）。
 *
 * DSH 主题以 `--dsw-*` 语义令牌描述调色板，官方客户端样式直接消费这些令牌；
 * 本宿主壳体消费 `--void-*` 令牌，因此主题生效时需把语义令牌反向映射回宿主令牌，
 * 通过独立样式表以 `!important` 覆盖根节点令牌（高于宿主外观设置的内联写入），
 * 并把宿主外壳令牌派生到主题基础层，使设置面板、顶栏等固定色区块跟随主题。
 *
 * 映射表与 `styles/index.css` 的 DSH 令牌别名层共用同一份语义契约；别名层新增或
 * 调整映射时必须同步本表（Jest 用例会校验两处一致）。
 */

/** 主题配色方案 */
export type DshThemeColorScheme = 'light' | 'dark';

/** 主题呈现输入（快照 active 主题的最小消费面） */
export interface DshThemePresentation {
  /** 主题 id（内置 light/dark 表示交还宿主自身调色板） */
  readonly id: string;
  /** 主题配色方案 */
  readonly colorScheme: DshThemeColorScheme;
  /** 主题令牌表（`--dsw-*` → CSS 值） */
  readonly tokens: Readonly<Record<string, string>>;
}

/** 宿主主题呈现器 */
export interface DshThemePresenter {
  /** 应用主题（null 或内置主题表示恢复宿主默认外观） */
  present(theme: DshThemePresentation | null): void;
}

/**
 * 宿主令牌别名表（[DSH 令牌, 宿主令牌]，顺序即语义优先级：同一宿主令牌取首个定义者）
 *
 * 与 `styles/index.css` 中 `.ref-plugin-slot-scope, .yuna-scope` 别名层一一对应。
 */
export const DSH_THEME_TOKEN_ALIASES: ReadonlyArray<readonly [string, string]> = [
  // ── 背景层 ──
  ['--dsw-alias-bg-base', '--void-bg-0'],
  ['--dsw-alias-bg-layer-1', '--void-bg-1'],
  ['--dsw-alias-bg-l1', '--void-bg-1'],
  ['--dsw-alias-bg-module-platform', '--void-bg-1'],
  ['--dsw-alias-toast-bg', '--void-bg-1'],
  ['--dsw-specific-bubble', '--void-bg-1'],
  ['--dsw-specific-input-major', '--void-bg-1'],
  ['--dsw-specific-menu', '--void-bg-1'],
  ['--dsw-alias-bg-layer-2', '--void-bg-2'],
  ['--dsw-alias-bg-secondary', '--void-bg-2'],
  ['--dsw-alias-bg-overlay', '--void-bg-2'],
  ['--dsw-alias-bg-skeleton', '--void-bg-2'],
  ['--dsw-alias-button-floating-fill', '--void-bg-2'],
  ['--dsw-alias-interactive-bg-hover', '--void-bg-2'],
  ['--dsw-alias-interactive-bg-hover-solid', '--void-bg-2'],
  ['--dsw-alias-markdown-code-block', '--void-bg-2'],
  ['--dsw-alias-tooltip-bg', '--void-bg-2'],
  ['--dsw-alias-label-caution-background', '--void-bg-2'],
  ['--dsw-alias-bg-layer-3', '--void-bg-3'],
  ['--dsw-alias-interactive-bg-active', '--void-bg-3'],
  ['--dsw-static-neutral-00', '--void-bg-3'],
  // ── 边框 ──
  ['--dsw-alias-border-l2', '--void-border'],
  ['--dsw-alias-border-l3', '--void-border'],
  ['--dsw-alias-border-l1', '--void-border-soft'],
  // ── 文字 ──
  ['--dsw-alias-label-primary', '--void-fg-0'],
  ['--dsw-alias-label-secondary', '--void-fg-1'],
  ['--dsw-alias-label-tertiary', '--void-fg-2'],
  ['--dsw-alias-label-quaternary', '--void-fg-3'],
  ['--dsw-alias-label-dimmed', '--void-fg-3'],
  ['--dsw-alias-label-caption', '--void-fg-3'],
  ['--dsw-alias-label-shimmer', '--void-fg-0'],
  ['--dsw-alias-switch-thumb', '--void-bg-0'],
  // ── 品牌与交互 ──
  ['--dsw-alias-brand-primary', '--void-accent'],
  ['--dsw-alias-state-business-primary', '--void-accent'],
  ['--dsw-alias-label-primary-foreground', '--void-accent-contrast'],
  ['--dsw-alias-button-info-fill', '--void-accent-soft'],
  ['--dsw-alias-bg-multi-select', '--void-accent-soft'],
  ['--dsw-alias-button-info-hover', '--void-accent-glow'],
  ['--dsw-focus-ring-color', '--void-ring'],
  // ── 状态色 ──
  ['--dsw-alias-label-success', '--void-status-success'],
  ['--dsw-alias-state-success-primary', '--void-status-success'],
  ['--dsw-alias-state-error-primary', '--void-status-danger'],
  ['--dsw-alias-state-error-secondary', '--void-status-danger'],
  ['--dsw-alias-label-error', '--void-status-danger-text'],
  ['--dsw-alias-label-warning', '--void-status-warning'],
  ['--dsw-alias-label-caution', '--void-status-warning'],
  ['--dsw-alias-state-warn-primary', '--void-status-warning'],
  ['--dsw-alias-state-warn-label', '--void-status-warning'],
  ['--dsw-alias-state-warn-tertiary', '--void-status-warning'],
  ['--dsw-alias-state-warning-primary', '--void-status-warning'],
  ['--dsw-alias-settings-card-fill', '--void-bg-1'],
  ['--dsw-alias-settings-card-stroke', '--void-border-soft'],
  // ── 浮层与滚动条 ──
  ['--dsw-alias-bg-mask', '--void-overlay-scrim'],
  ['--dsw-alias-bg-mask-1', '--void-overlay-scrim'],
  ['--dsw-elevation-panel', '--void-shadow-card'],
  ['--dsw-elevation-prominent', '--void-shadow-card'],
  ['--dsw-shadow-lv2', '--void-shadow-card'],
  ['--dsw-specific-sidebar-fill', '--void-sidebar-fill'],
  ['--dsw-alias-scrollbar-bg-l1', '--void-scrollbar-track'],
  ['--dsw-alias-scrollbar-bg-l2', '--void-scrollbar-thumb'],
  ['--dsw-alias-scrollbar-hover-l1', '--void-scrollbar-thumb-hover'],
  ['--dsw-alias-scrollbar-hover-l2', '--void-scrollbar-thumb-active'],
  // ── 圆角与字号（主题仅声明颜色令牌，映射保留完整契约面） ──
  ['--dsw-radius-xs', '--void-radius-xs'],
  ['--dsw-radius-sm', '--void-radius-sm'],
  ['--dsw-radius-md', '--void-radius-md'],
  ['--dsw-radius-lg', '--void-radius-lg'],
  ['--dsw-radius-xl', '--void-radius-xl'],
  ['--dsw-radius-panel', '--void-radius-lg'],
  ['--dsw-font-xxxs-11', '--void-font-size-xs'],
  ['--dsw-font-xxs-12', '--void-font-size-sm'],
  ['--dsw-font-s-14', '--void-font-size-lg'],
  ['--dsw-font-markdown-code-block-small', '--void-font-size-xs'],
  // 外观选择态令牌追加在表尾，避免抢占宿主令牌（--void-accent 等）的既有反向映射
  ['--dsw-alias-appearance-selected-fill', '--void-accent-soft'],
  ['--dsw-alias-appearance-selected-border', '--void-accent'],
];

/** 反向映射表（宿主令牌 → 首个语义令牌名），模块级建一次 */
const hostToDswToken = new Map<string, string>();
for (const [dswToken, hostToken] of DSH_THEME_TOKEN_ALIASES) {
  if (!hostToDswToken.has(hostToken)) {
    hostToDswToken.set(hostToken, dswToken);
  }
}

/**
 * 把主题令牌表折算为宿主令牌值表
 *
 * @param tokens 主题令牌表（`--dsw-*` → CSS 值）
 * @returns 宿主令牌名（`--void-*`）→ CSS 值
 */
export function buildHostTokenValues(
  tokens: Readonly<Record<string, string>>,
): Map<string, string> {
  const values = new Map<string, string>();
  for (const [hostToken, dswToken] of hostToDswToken) {
    const raw = tokens[dswToken];
    if (typeof raw === 'string' && raw.trim().length > 0) {
      values.set(hostToken, raw.trim());
    }
  }
  return values;
}

/** 主题接管样式元素 id（主题生效期间常驻 head） */
const THEME_OVERRIDE_STYLE_ID = 'dsh-theme-host-overrides';

/** 主题刷新信号变量名（写入根节点内联，触发宿主外观订阅者重算） */
const THEME_REVISION_VAR = '--dsh-theme-revision';

/** 配色接管状态（同一文档同一时刻只允许一个主题接管配色属性） */
interface DshSchemeTakeover {
  /** 持有者标识 */
  readonly token: object;
  /** 接管前的配色属性值 */
  readonly savedScheme: string | null;
  /** 当前接管方案 */
  scheme: DshThemeColorScheme;
  /** 接管期间宿主最近一次写出的配色意图（undefined 表示宿主未改写） */
  hostIntent: string | null | undefined;
  /** 配色属性纠正观察器（环境不支持时为空） */
  observer: MutationObserver | null;
}

/** 当前配色接管状态 */
let schemeTakeover: DshSchemeTakeover | null = null;

/** 当前接管样式表的持有者标识 */
let overrideStyleOwner: object | null = null;

/** 主题刷新序号（跨呈现器单调递增，保证刷新信号每次变化） */
let themeRevision = 0;

/**
 * 宿主专属表面令牌的派生关系（[宿主外壳令牌, 主题基础令牌]）
 *
 * 宿主样式包把外壳色写死为固定色值（设置面板、顶栏、输入框等），不参与
 * `--void-bg-*` 派生，插件主题只换基础层时外壳会保持旧配色。主题接管期间
 * 把外壳令牌指回主题基础层与品牌色，使整个界面跟随主题；基础令牌未由主题
 * 提供时不派生，保持宿主默认外观。
 */
const DSH_CHROME_TOKEN_DERIVATIONS: ReadonlyArray<readonly [string, string]> = [
  ['--void-settings-root-bg', '--void-bg-1'],
  ['--void-settings-main-bg', '--void-bg-1'],
  ['--void-settings-sidebar-bg', '--void-bg-2'],
  ['--void-settings-backdrop-bg', '--void-bg-0'],
  ['--ref-menubar-chrome-bg', '--void-bg-1'],
  ['--void-input-bg', '--void-bg-1'],
  ['--void-accent-cool', '--void-accent'],
  ['--void-ring', '--void-accent'],
];

/** 取接管样式元素（不存在时创建到 head） */
function ensureOverrideStyle(doc: Document): HTMLStyleElement {
  let style = doc.getElementById(THEME_OVERRIDE_STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement('style');
    style.id = THEME_OVERRIDE_STYLE_ID;
    (doc.head ?? doc.documentElement).appendChild(style);
  }
  return style;
}

/** 写入接管样式表（`!important` 保证高于宿主内联写入） */
function writeOverrideStyle(doc: Document, tokens: Map<string, string>): void {
  const style = ensureOverrideStyle(doc);
  if (tokens.size === 0) {
    style.textContent = '';
    return;
  }
  const declarations: string[] = [];
  for (const [name, value] of tokens) {
    declarations.push(`  ${name}: ${value} !important;`);
  }
  for (const [chromeToken, baseToken] of DSH_CHROME_TOKEN_DERIVATIONS) {
    // info 仅当主题提供基础令牌且未直接提供外壳令牌时派生，避免覆盖主题自身定义
    if (!tokens.has(baseToken) || tokens.has(chromeToken)) {
      continue;
    }
    declarations.push(`  ${chromeToken}: var(${baseToken}) !important;`);
  }
  style.textContent = `:root {\n${declarations.join('\n')}\n}\n`;
}

/** 移除接管样式表 */
function removeOverrideStyle(doc: Document): void {
  doc.getElementById(THEME_OVERRIDE_STYLE_ID)?.remove();
}

/**
 * 取得配色接管权
 *
 * 接管期间宿主改写 `data-color-scheme`（外观设置重应用、配色广播）会被纠正，
 * 并记录宿主意图用于交还时恢复；新接管者出现时旧观察器立即停用，避免两个
 * 呈现器各自纠正成不同方案形成无限互相改写。
 *
 * @param token 接管者标识
 * @param root 根节点
 * @param scheme 接管方案
 */
function beginSchemeTakeover(token: object, root: HTMLElement, scheme: DshThemeColorScheme): void {
  const previous = schemeTakeover;
  if (previous && previous.token !== token) {
    previous.observer?.disconnect();
    schemeTakeover = null;
  }
  if (!schemeTakeover) {
    const state: DshSchemeTakeover = {
      token,
      savedScheme: root.getAttribute('data-color-scheme'),
      scheme,
      hostIntent: undefined,
      observer: null,
    };
    if (typeof MutationObserver !== 'undefined') {
      state.observer = new MutationObserver(() => {
        const current = schemeTakeover;
        if (!current) {
          return;
        }
        const value = root.getAttribute('data-color-scheme');
        if (value === current.scheme) {
          return;
        }
        // info 当前值异于接管方案即宿主写出的意图（自身纠正写入与接管方案等值）
        current.hostIntent = value;
        root.setAttribute('data-color-scheme', current.scheme);
      });
      state.observer.observe(root, { attributes: true, attributeFilter: ['data-color-scheme'] });
    }
    schemeTakeover = state;
  } else {
    schemeTakeover.scheme = scheme;
  }
  if (root.getAttribute('data-color-scheme') !== scheme) {
    root.setAttribute('data-color-scheme', scheme);
  }
}

/**
 * 交还配色接管权并恢复配色属性
 *
 * 仅当前持有者可以交还；恢复值优先取接管期间宿主写出的意图，其次取接管前原值。
 *
 * @param token 接管者标识
 * @param root 根节点
 */
function endSchemeTakeover(token: object, root: HTMLElement): void {
  const state = schemeTakeover;
  if (!state || state.token !== token) {
    return;
  }
  state.observer?.disconnect();
  schemeTakeover = null;
  const next = state.hostIntent !== undefined ? state.hostIntent : state.savedScheme;
  if (next === null) {
    root.removeAttribute('data-color-scheme');
    return;
  }
  root.setAttribute('data-color-scheme', next);
}

/**
 * 创建宿主主题呈现器
 *
 * 主题接管通过独立样式表（`!important`）实现，而不是写根节点内联令牌：
 * 宿主外观设置链路（`applyAppearanceSettingsToDom`）会按自己的变量清单写/清
 * 根节点内联样式，内联写入彼此覆盖会让主题在打开设置等动作后静默失效。
 * 样式表 `!important` 声明优先于内联普通声明，宿主重写内联也不影响主题，
 * 交还内置时移除样式表即可回到宿主外观。
 *
 * `data-color-scheme` 由主题暂时接管（组件明暗算法依赖该属性），接管期间
 * 宿主改写该属性会被纠正；交还内置时按接管期记录到的宿主意图恢复。
 *
 * @param doc 目标文档（缺省取全局 document；无 DOM 环境为空）
 * @returns 呈现器
 */
export function createDshThemePresenter(
  doc: Document | null = typeof document === 'undefined' ? null : document,
): DshThemePresenter {
  const root = doc?.documentElement ?? null;
  /** 本呈现器的接管者标识（区分同文档内的其他呈现器实例） */
  const token: object = {};

  return {
    present(theme: DshThemePresentation | null): void {
      if (!doc || !root) {
        return;
      }
      const isBuiltin = theme === null || theme.id === 'light' || theme.id === 'dark';
      if (isBuiltin) {
        // info 只有当前样式表持有者才移除样式与刷新信号，避免旧实例收回新实例的接管
        if (overrideStyleOwner === token) {
          overrideStyleOwner = null;
          removeOverrideStyle(doc);
          root.style.removeProperty(THEME_REVISION_VAR);
        }
        endSchemeTakeover(token, root);
        return;
      }

      overrideStyleOwner = token;
      writeOverrideStyle(doc, buildHostTokenValues(theme.tokens));
      beginSchemeTakeover(token, root, theme.colorScheme);

      // info 主题令牌切换不一定改变配色属性：写内联刷新信号，让宿主外观订阅者重算
      themeRevision += 1;
      root.style.setProperty(THEME_REVISION_VAR, String(themeRevision));
    },
  };
}
