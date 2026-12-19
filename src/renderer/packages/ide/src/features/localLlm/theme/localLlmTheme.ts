/**
 * 本地 LLM 管理页的语义视觉角色。
 *
 * 所有角色都映射到 IDE 与 Super Agent 共用的 --void-* 令牌，
 * 明暗切换只改变令牌值，因此本文件不保存任何固定的浅色或深色值。
 */

// 语义视觉角色清单
export type LocalLlmThemeRole =
  | 'background'
  | 'panel'
  | 'overlay'
  | 'border'
  | 'borderSoft'
  | 'textPrimary'
  | 'textSecondary'
  | 'textMuted'
  | 'hover'
  | 'selected'
  | 'accent'
  | 'accentSoft'
  | 'success'
  | 'successSoft'
  | 'warning'
  | 'warningSoft'
  | 'danger'
  | 'dangerSoft'
  | 'scrim'
  | 'shadow';

// 每个语义角色对应的主题令牌名
export const LOCAL_LLM_THEME_VARIABLES: Record<LocalLlmThemeRole, string> = {
  background: '--void-bg-0',
  panel: '--void-bg-1',
  overlay: '--void-bg-2',
  border: '--void-border',
  borderSoft: '--void-border-soft',
  textPrimary: '--void-fg-0',
  textSecondary: '--void-fg-1',
  textMuted: '--void-fg-2',
  hover: '--void-bg-3',
  selected: '--void-accent-soft',
  accent: '--void-accent-cool',
  accentSoft: '--void-accent-soft',
  success: '--void-status-success',
  successSoft: '--void-status-success-soft',
  warning: '--void-status-warning',
  warningSoft: '--void-status-warning-soft',
  danger: '--void-status-danger',
  dangerSoft: '--void-status-error-soft',
  scrim: '--void-overlay-scrim',
  shadow: '--void-shadow-card',
};

// 语义角色到 CSS 变量引用的映射
export type LocalLlmTheme = Record<LocalLlmThemeRole, string>;

// 由角色令牌表生成 CSS 变量引用，确保主题切换即时生效
function buildTheme(): LocalLlmTheme {
  // 逐个把角色转换为 var() 引用
  const entries = Object.entries(LOCAL_LLM_THEME_VARIABLES).map(([role, variable]) => [
    role,
    `var(${variable})`,
  ]);
  return Object.fromEntries(entries) as LocalLlmTheme;
}

// 供 styled-components 直接消费的语义角色表
export const localLlmTheme: LocalLlmTheme = buildTheme();

// 读取元素上某个角色当前解析到的样式值，供主题切换与测试使用
export function readLocalLlmThemeRole(
  element: Element | null,
  role: LocalLlmThemeRole,
): string {
  if (!element) {
    return '';
  }
  return getComputedStyle(element).getPropertyValue(LOCAL_LLM_THEME_VARIABLES[role]).trim();
}
