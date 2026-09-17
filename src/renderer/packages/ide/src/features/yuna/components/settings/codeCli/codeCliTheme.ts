/**
 * codeCliTheme — 编码CLI组件主题变量映射
 * 全部为 CSS 变量透传（styled-components 内使用），亮暗主题切换自动响应
 */

/** 编码CLI组件主题变量映射（CSS 变量透传，自动响应亮暗切换） */
export const codeCliTheme = {
  /** 页面级表面背景 */
  bgSurface: 'var(--color-bg-surface)',
  /** 浮层/卡片抬升背景 */
  bgElevated: 'var(--color-bg-elevated)',
  /** hover 背景 */
  bgHover: 'var(--color-bg-hover)',
  /** 主文字色 */
  textPrimary: 'var(--color-text-primary)',
  /** 次要文字色 */
  textSecondary: 'var(--color-text-secondary)',
  /** 默认描边色 */
  borderDefault: 'var(--color-border-default)',
  /** 强调色（主按钮/选中态） */
  accent: 'var(--color-accent)',
  /** 强调色弱化底（8% 透明度面） */
  tintSoft: 'var(--surface-tint-soft)',
  /** 危险色（错误文案/警示） */
  danger: 'var(--void-danger, #ef4444)',
  /** 成功色（登录态等正向状态标识） */
  success: 'var(--void-git-added, #21c990)',
  /** 成功色弱化底（登录态徽标底色） */
  successSoft: 'var(--void-git-added-soft, rgba(33, 201, 144, 0.12))',
  /** 警告色（可升级版本号/安装异常徽标文字） */
  warning: 'var(--void-status-warning, #f9c047)',
  /** 警告色弱化底（安装异常徽标底色） */
  warningSoft: 'var(--void-status-warning-soft, rgba(249, 192, 71, 0.12))',
  /** 危险色弱化底（多版本并存徽标/错误行底色） */
  dangerSoft: 'var(--void-status-error-soft, rgba(255, 77, 79, 0.14))',
  /** 等宽字体族（版本号展示） */
  fontMono: "'Cascadia Code', 'Fira Code', 'Consolas', 'Monaco', 'Courier New', monospace",
  /** 卡片圆角 */
  radiusCard: '12px',
  /** 弹窗阴影（与 ref-model-dd 弹出层一致） */
  shadowModal: '0 24px 80px rgba(0, 0, 0, 0.55)',
} as const;
