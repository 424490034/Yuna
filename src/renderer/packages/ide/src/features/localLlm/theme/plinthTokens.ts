/**
 * Plinth 风格形态令牌：圆角、间距、字号、动效为固定数值，颜色一律映射主题令牌。
 *
 * 仅本地 LLM 管理窗口使用；颜色随 IDE 明暗主题即时切换。
 */
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 圆角规格（tile < row < panel < card < slab）
export const PT_RADIUS = {
  tile: '4px',
  row: '20px',
  panel: '24px',
  card: '26px',
  slab: '30px',
  full: '9999px',
} as const;

// 字号规格
export const PT_TYPE = {
  viewTitle: '38px',
  slabHead: '26px',
  section: '19px',
  cardTitle: '17px',
  item: '15px',
  body: '14px',
  meta: '13px',
  eyebrow: '12px',
  badge: '11px',
  numeric: '26px',
} as const;

// 间距与尺寸规格
export const PT_SPACE = {
  railWidth: '92px',
  rowHeight: '64px',
  controlHeight: '40px',
  controlHeightSm: '32px',
  cardPadding: '18px',
  pageGap: '22px',
  contentMax: '1180px',
  dot: '8px',
} as const;

// 动效规格
export const PT_MOTION = {
  fast: '120ms',
  select: '150ms',
  base: '200ms',
  easeStandard: 'cubic-bezier(0.2, 0, 0, 1)',
  easeEnter: 'cubic-bezier(0.23, 1, 0.32, 1)',
  pressScale: '0.97',
  lift: '-2px',
} as const;

// 颜色角色：全部映射 --void-* 主题令牌
export const PT_COLORS = {
  paper: theme.background,
  pebble: theme.panel,
  chip: theme.overlay,
  hairline: theme.borderSoft,
  outline: theme.border,
  ink: theme.textPrimary,
  text: theme.textSecondary,
  secondary: theme.textMuted,
  action: theme.accent,
  actionSoft: theme.accentSoft,
  success: theme.success,
  successSoft: theme.successSoft,
  warning: theme.warning,
  warningSoft: theme.warningSoft,
  danger: theme.danger,
  dangerSoft: theme.dangerSoft,
  // 石板面板：恒深色的倒置石面（局部令牌由 SlabSkin 按主题注入）
  slabTop: 'var(--llm-slab-from)',
  slabBottom: 'var(--llm-slab-to)',
  slabHair: 'var(--llm-slab-hair)',
  slabInk: 'var(--llm-slab-ink)',
  slabMeta: 'var(--llm-slab-meta)',
} as const;
