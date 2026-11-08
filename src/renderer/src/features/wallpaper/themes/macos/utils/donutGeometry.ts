// info 桌面拖入转换圆盘几何与尺寸常量
// info 角度以 12 点方向为 0，顺时针递增，与圆盘视觉一致

import { FontSize } from '../../../../../styles/FontSize'

// info 主环外半径（与圆盘视觉基准一致）
export const DONUT_OUTER_RADIUS = 150

// info 中心孔比例
export const DONUT_HOLE_RATIO = 0.42

// info 主环内半径
export const DONUT_INNER_RADIUS = DONUT_OUTER_RADIUS * DONUT_HOLE_RATIO

// info 中心圆半径（略小于内半径，留出边框）
export const DONUT_HUB_RADIUS = DONUT_INNER_RADIUS - 2

// info 主环切片间隙
export const DONUT_SLICE_GAP = 3

// info 主环悬停外弹距离
export const DONUT_POP_OUT = 7

// info 子环内半径
export const DONUT_SUB_INNER_RADIUS = DONUT_OUTER_RADIUS + 8

// info 子环外半径
export const DONUT_SUB_OUTER_RADIUS = DONUT_OUTER_RADIUS + 64

// info 子环切片间隙
export const DONUT_SUB_SLICE_GAP = 2

// info 子环悬停外弹距离
export const DONUT_SUB_POP_OUT = 5

// info 子环切片最小宽度（保证标签可读）
export const DONUT_MIN_SUB_WIDTH = 44

// info 子环向相邻分类扇区外扩的比例
export const DONUT_SUB_OVERHANG = 0.25

// info 圆盘画布留白（阴影与边距）
export const DONUT_VIEW_PADDING = 28

// info 圆盘画布边长
export const DONUT_SIZE = 2 * (DONUT_SUB_OUTER_RADIUS + DONUT_VIEW_PADDING)

// info 圆盘画布中心
export const DONUT_CENTER = DONUT_SIZE / 2

// info 主环标签字号
export const DONUT_MAIN_LABEL_FONT_SIZE = FontSize.Small

// info 主环标签副文案字号
export const DONUT_MAIN_CAPTION_FONT_SIZE = FontSize.XXSmall

// info 子环标签字号
export const DONUT_SUB_LABEL_FONT_SIZE = FontSize.XXSmall

// info 主环标签最大宽度
export const DONUT_MAIN_LABEL_MAX_WIDTH = 140

// info 子环标签最大宽度
export const DONUT_SUB_LABEL_MAX_WIDTH = 110

// info 主环标签中心半径
export const DONUT_MAIN_MID_RADIUS = (DONUT_INNER_RADIUS + DONUT_OUTER_RADIUS) / 2

// info 子环标签中心半径
export const DONUT_SUB_MID_RADIUS = (DONUT_SUB_INNER_RADIUS + DONUT_SUB_OUTER_RADIUS) / 2

// info 圆盘可见半径（含标签横向溢出与悬停外弹）
export const DONUT_VISUAL_RADIUS = Math.max(
  DONUT_OUTER_RADIUS + DONUT_POP_OUT,
  DONUT_MAIN_MID_RADIUS + DONUT_MAIN_LABEL_MAX_WIDTH / 2 + DONUT_POP_OUT,
  DONUT_SUB_OUTER_RADIUS + DONUT_SUB_POP_OUT,
  DONUT_SUB_MID_RADIUS + DONUT_SUB_LABEL_MAX_WIDTH / 2 + DONUT_SUB_POP_OUT,
)

// info 圆盘定位钳制半径（含标签与阴影余量）
export const DONUT_CLAMP_RADIUS = DONUT_VISUAL_RADIUS + 8

// info 平面坐标
export interface DonutPoint {
  /** 横坐标 */
  x: number
  /** 纵坐标 */
  y: number
}

// info 数值保留两位小数，压缩 SVG path 体积
function round(value: number): number {
  return Math.round(value * 100) / 100
}

// info 将顺时针角度与半径转换为平面坐标
export function polarPoint(params: {
  cx: number
  cy: number
  radius: number
  angle: number
}): DonutPoint {
  const { cx, cy, radius, angle } = params
  return {
    x: cx + radius * Math.sin(angle),
    y: cy - radius * Math.cos(angle),
  }
}

// info 生成环形扇区 SVG path
export function wedgePath(params: {
  cx: number
  cy: number
  innerRadius: number
  outerRadius: number
  midAngle: number
  span: number
  gap: number
}): string {
  const { cx, cy, innerRadius, outerRadius, midAngle, span, gap } = params
  const outerHalf = Math.max(0.0001, span / 2 - gap / 2 / outerRadius)
  const innerHalf = Math.max(0.0001, span / 2 - gap / 2 / innerRadius)
  const outerStart = polarPoint({ cx, cy, radius: outerRadius, angle: midAngle - outerHalf })
  const outerEnd = polarPoint({ cx, cy, radius: outerRadius, angle: midAngle + outerHalf })
  const innerStart = polarPoint({ cx, cy, radius: innerRadius, angle: midAngle - innerHalf })
  const innerEnd = polarPoint({ cx, cy, radius: innerRadius, angle: midAngle + innerHalf })
  const outerLarge = outerHalf * 2 > Math.PI ? 1 : 0
  const innerLarge = innerHalf * 2 > Math.PI ? 1 : 0
  return [
    `M ${round(outerStart.x)} ${round(outerStart.y)}`,
    `A ${round(outerRadius)} ${round(outerRadius)} 0 ${outerLarge} 1 ${round(outerEnd.x)} ${round(outerEnd.y)}`,
    `L ${round(innerEnd.x)} ${round(innerEnd.y)}`,
    `A ${round(innerRadius)} ${round(innerRadius)} 0 ${innerLarge} 0 ${round(innerStart.x)} ${round(innerStart.y)}`,
    'Z',
  ].join(' ')
}

// info 单个切片角度
export function sliceSpan(count: number): number {
  return count <= 0 ? Math.PI * 2 : (Math.PI * 2) / count
}

// info 单个切片中心角度
export function sliceMidAngle(index: number, count: number): number {
  return index * sliceSpan(count)
}

// info 子环单个切片角度（含最小宽度与外扩，最多铺满一圈）
export function subSpan(parentSpan: number, count: number, midRadius = 0): number {
  if (count <= 0) return 0
  const span = (parentSpan * (1 + 2 * DONUT_SUB_OVERHANG)) / count
  const minSpan = midRadius > 0 ? DONUT_MIN_SUB_WIDTH / midRadius : 0
  return Math.min(Math.max(span, minSpan), (Math.PI * 2) / count)
}

// info 子环切片中心角度（以分类中心角为中心扇开）
export function subMidAngle(params: {
  parentMid: number
  index: number
  count: number
  span: number
}): number {
  const { parentMid, index, count, span } = params
  return parentMid + (index - (count - 1) / 2) * span
}

// info 将圆盘中心钳制在视口内，避免圆盘越界
export function clampDonutCenter(params: {
  x: number
  y: number
  radius: number
  viewportWidth: number
  viewportHeight: number
  margin?: number
}): DonutPoint {
  const { x, y, radius, viewportWidth, viewportHeight, margin = 12 } = params
  const half = radius + margin
  const clampAxis = (value: number, size: number): number =>
    size < half * 2 ? size / 2 : Math.min(Math.max(value, half), size - half)
  return {
    x: clampAxis(x, viewportWidth),
    y: clampAxis(y, viewportHeight),
  }
}

// info 分类中文展示名
const CATEGORY_LABELS: Record<string, string> = {
  image: '图片',
  document: '文档',
  ebook: '电子书',
  pdf: 'PDF',
  text: '文本',
  video: '视频',
  audio: '音频',
  archive: '压缩包',
  spreadsheet: '表格',
  presentation: '演示',
  hwp: 'HWP',
  vector: '矢量',
  font: '字体',
  data: '数据',
  '3d': '3D',
  cad: 'CAD',
  geospatial: '地理',
  subtitle: '字幕',
  other: '其他',
}

// info 返回分类中文名，未知分类回退首字母大写
export function categoryDisplayLabel(category: string): string {
  if (!category) return CATEGORY_LABELS.other
  return (
    CATEGORY_LABELS[category.toLowerCase()] ??
    category.charAt(0).toUpperCase() + category.slice(1)
  )
}

// info 分类切片副文案（格式数量）
export function categoryCaption(count: number): string {
  return `${count} 个`
}
