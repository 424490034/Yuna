/**
 * 会话 HTML 导出：内联主题样式
 *
 * 口径：
 * - 全部颜色集中在明暗两套令牌中，由 prefers-color-scheme 自动切换；
 * - 样式只引用变量，不引用外部资源，也不内联事件处理器。
 */

/** 主题颜色令牌 */
export interface HtmlThemeColors {
  /** 页面背景 */
  pageBg: string;
  /** 页面前景 */
  pageFg: string;
  /** 卡片背景 */
  cardBg: string;
  /** 边框 */
  border: string;
  /** 次要文字 */
  muted: string;
  /** 强调色 */
  accent: string;
  /** 代码背景 */
  codeBg: string;
  /** 代码前景 */
  codeFg: string;
  /** 工具块背景 */
  toolBg: string;
  /** 工具块边框 */
  toolBorder: string;
  /** 成功徽标前景 */
  okFg: string;
  /** 成功徽标背景 */
  okBg: string;
  /** 失败徽标前景 */
  failFg: string;
  /** 失败徽标背景 */
  failBg: string;
}

/** 亮色令牌 */
const LIGHT_THEME: HtmlThemeColors = {
  pageBg: '#f5f6f8',
  pageFg: '#1f2328',
  cardBg: '#ffffff',
  border: '#d8dce2',
  muted: '#616a75',
  accent: '#1a63c9',
  codeBg: '#f0f2f5',
  codeFg: '#24292f',
  toolBg: '#f8fafc',
  toolBorder: '#dde3ea',
  okFg: '#17663a',
  okBg: '#e2f5ea',
  failFg: '#a3252b',
  failBg: '#fdecec',
};

/** 暗色令牌 */
const DARK_THEME: HtmlThemeColors = {
  pageBg: '#16181d',
  pageFg: '#e6e8eb',
  cardBg: '#1e2127',
  border: '#333842',
  muted: '#9aa3ad',
  accent: '#6ea8fe',
  codeBg: '#121418',
  codeFg: '#e6e8eb',
  toolBg: '#1a1d23',
  toolBorder: '#30353e',
  okFg: '#8fe0b0',
  okBg: '#1b3427',
  failFg: '#ffb3b8',
  failBg: '#3a2024',
};

/**
 * 令牌转 CSS 变量声明
 *
 * @param colors 颜色令牌
 * @returns CSS 变量声明串
 */
function toCssVariables(colors: HtmlThemeColors): string {
  return [
    `--page-bg: ${colors.pageBg};`,
    `--page-fg: ${colors.pageFg};`,
    `--card-bg: ${colors.cardBg};`,
    `--border: ${colors.border};`,
    `--muted: ${colors.muted};`,
    `--accent: ${colors.accent};`,
    `--code-bg: ${colors.codeBg};`,
    `--code-fg: ${colors.codeFg};`,
    `--tool-bg: ${colors.toolBg};`,
    `--tool-border: ${colors.toolBorder};`,
    `--ok-fg: ${colors.okFg};`,
    `--ok-bg: ${colors.okBg};`,
    `--fail-fg: ${colors.failFg};`,
    `--fail-bg: ${colors.failBg};`,
  ].join(' ');
}

/** 固定排版规则（只引用颜色变量） */
const LAYOUT_RULES = [
  '* { box-sizing: border-box; }',
  'body { margin: 0; background: var(--page-bg); color: var(--page-fg); font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.7; }',
  'main { max-width: 980px; margin: 0 auto; padding: 32px 16px 64px; }',
  'h1 { font-size: 26px; margin: 0 0 8px; }',
  '.subtitle { color: var(--muted); font-size: 13px; margin: 0 0 24px; }',
  '.toc { border: 1px solid var(--border); background: var(--card-bg); border-radius: 12px; padding: 14px 18px; margin-bottom: 24px; }',
  '.toc-title { color: var(--muted); font-size: 13px; font-weight: 600; letter-spacing: 0.04em; margin-bottom: 8px; }',
  '.toc-list { display: grid; gap: 4px; list-style: none; margin: 0; padding: 0; max-height: 320px; overflow: auto; }',
  '.toc-item a { display: flex; gap: 10px; align-items: baseline; border-radius: 6px; color: inherit; font-size: 13px; padding: 2px 4px; text-decoration: none; }',
  '.toc-item a:hover { background: var(--tool-bg); }',
  '.toc-turn { color: var(--muted); min-width: 48px; }',
  '.toc-role { font-weight: 600; min-width: 40px; }',
  '.toc-preview { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
  '.role-jump { color: var(--muted); font-size: 13px; margin-top: 10px; }',
  '.role-jump a { color: var(--accent); }',
  '.message { border: 1px solid var(--border); background: var(--card-bg); border-radius: 12px; margin-bottom: 16px; padding: 16px 18px; scroll-margin-top: 16px; }',
  '.message:target { outline: 2px solid var(--accent); outline-offset: 1px; }',
  '.message h2 { display: flex; gap: 12px; align-items: baseline; font-size: 14px; margin: 0 0 10px; }',
  '.anchor { color: var(--muted); font-weight: 400; text-decoration: none; }',
  '.role { font-weight: 600; letter-spacing: 0.04em; }',
  '.turn, .time { color: var(--muted); font-size: 12px; }',
  '.content p { margin: 0 0 8px; overflow-wrap: anywhere; white-space: pre-wrap; }',
  '.content p:last-child { margin-bottom: 0; }',
  '.tool { border: 1px solid var(--tool-border); background: var(--tool-bg); border-radius: 10px; margin-top: 12px; padding: 8px 12px; }',
  '.tool > summary { cursor: pointer; font-size: 13px; font-weight: 600; }',
  '.tool-name { font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; }',
  '.tool-hint { color: var(--muted); font-size: 12px; font-weight: 400; margin-left: 8px; }',
  '.badge { border-radius: 999px; font-size: 11px; margin-left: 8px; padding: 1px 8px; }',
  '.badge-ok { background: var(--ok-bg); color: var(--ok-fg); }',
  '.badge-fail { background: var(--fail-bg); color: var(--fail-fg); }',
  '.tool-body { display: grid; gap: 10px; margin-top: 10px; }',
  '.tool-row { display: grid; gap: 4px; }',
  '.tool-label { color: var(--muted); font-size: 12px; }',
  'pre { background: var(--code-bg); border-radius: 8px; color: var(--code-fg); font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; font-size: 12px; line-height: 1.6; margin: 0; overflow: auto; overflow-wrap: anywhere; padding: 10px 12px; white-space: pre-wrap; }',
  '.tool-full { margin-top: 6px; }',
  '.tool-full > summary { color: var(--accent); cursor: pointer; font-size: 12px; }',
  '.truncate-note, .notice { color: var(--muted); font-size: 13px; }',
  '.notice { border: 1px dashed var(--border); border-radius: 10px; margin: 16px 0; padding: 12px 16px; }',
  'footer { color: var(--muted); font-size: 12px; margin-top: 24px; }',
];

/**
 * 构建内联样式
 *
 * @returns 完整样式表文本
 */
export function buildInlineStyle(): string {
  return [
    `:root { color-scheme: light dark; ${toCssVariables(LIGHT_THEME)} }`,
    `@media (prefers-color-scheme: dark) { :root { ${toCssVariables(DARK_THEME)} } }`,
    ...LAYOUT_RULES,
  ].join('\n');
}
