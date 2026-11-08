// info 桌面拖入转换圆盘的单层环
// info 主环按分类均分，子环按分类中心角扇形展开

import {
  polarPoint,
  sliceMidAngle,
  sliceSpan,
  subMidAngle,
  subSpan,
  wedgePath,
} from '../../utils/donutGeometry'
import {
  AccentPath,
  SliceCaption,
  SliceGroup,
  SliceLabel,
  SlicePath,
} from './styles'

// info 单个环切片
export interface DonutRingItem {
  /** 唯一 key */
  key: string
  /** 展示名 */
  label: string
  /** 副文案 */
  caption?: string
  /** 是否禁用 */
  disabled?: boolean
  /** 悬停提示 */
  title?: string
}

// info 环属性
export interface DonutRingProps {
  /** 圆心横坐标 */
  cx: number
  /** 圆心纵坐标 */
  cy: number
  /** 内半径 */
  innerRadius: number
  /** 外半径 */
  outerRadius: number
  /** 切片列表 */
  items: DonutRingItem[]
  /** 切片间隙 */
  gap: number
  /** 悬停外弹距离 */
  popOut: number
  /** 标签字号 */
  labelFontSize: string
  /** 副文案字号 */
  captionFontSize: string
  /** 标签最大宽度 */
  maxLabelWidth: number
  /** 当前悬停 key */
  hoveredKey: string | null
  /** 悬停回调 */
  onHover: (key: string | null) => void
  /** 选择回调 */
  onSelect: (key: string) => void
  /** 布局方式：均分或扇形展开 */
  layout?: 'equal' | 'fan'
  /** 扇形中心角 */
  parentMid?: number
  /** 扇形父级角度 */
  parentSpan?: number
  /** 是否纯装饰（加载/空态占位环） */
  decorative?: boolean
}

// info 圆盘单层环
export function DonutRing(props: DonutRingProps) {
  const {
    cx,
    cy,
    innerRadius,
    outerRadius,
    items,
    gap,
    popOut,
    labelFontSize,
    captionFontSize,
    maxLabelWidth,
    hoveredKey,
    onHover,
    onSelect,
    layout = 'equal',
    parentMid = 0,
    parentSpan,
    decorative = false,
  } = props

  const count = items.length
  if (count === 0) return null

  const midRadius = (innerRadius + outerRadius) / 2
  const span = layout === 'fan' ? subSpan(parentSpan ?? sliceSpan(count), count, midRadius) : sliceSpan(count)
  const labelHeight = outerRadius - innerRadius - 10

  return (
    <g>
      {items.map((item, index) => {
        const mid =
          layout === 'fan'
            ? subMidAngle({ parentMid, index, count, span })
            : sliceMidAngle(index, count)
        const path = wedgePath({ cx, cy, innerRadius, outerRadius, midAngle: mid, span, gap })
        const hot = hoveredKey === item.key && !item.disabled
        const offset = polarPoint({ cx: 0, cy: 0, radius: hot ? popOut : 0, angle: mid })
        const labelWidth = Math.min(maxLabelWidth, Math.max(24, span * midRadius - 8))
        const anchor = polarPoint({ cx, cy, radius: midRadius, angle: mid })
        const labelX = anchor.x - labelWidth / 2
        const labelY = anchor.y - labelHeight / 2

        return (
          <SliceGroup
            key={item.key}
            $decorative={decorative}
            role={decorative ? undefined : 'button'}
            tabIndex={decorative ? undefined : item.disabled ? -1 : 0}
            aria-label={
              decorative ? undefined : item.caption ? `${item.label} ${item.caption}` : item.label
            }
            aria-hidden={decorative ? 'true' : undefined}
            aria-disabled={decorative ? undefined : item.disabled ? 'true' : undefined}
            style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
            onMouseEnter={
              decorative || item.disabled ? undefined : () => onHover(item.key)
            }
            onMouseLeave={decorative ? undefined : () => onHover(null)}
            onClick={
              decorative
                ? undefined
                : () => {
                    if (!item.disabled) onSelect(item.key)
                  }
            }
            onKeyDown={
              decorative
                ? undefined
                : (event) => {
                    if (item.disabled) return
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onSelect(item.key)
                    }
                  }
            }
          >
            {item.title ? <title>{item.title}</title> : null}
            <SlicePath
              d={path}
              fill="var(--theme-donut-surface)"
              stroke="var(--theme-glass-border)"
              strokeWidth={1}
              opacity={item.disabled ? 0.45 : 1}
            />
            {hot ? <AccentPath d={path} fill="var(--theme-accent)" opacity={0.82} /> : null}
            {item.label ? (
              <foreignObject x={labelX} y={labelY} width={labelWidth} height={labelHeight} pointerEvents="none">
                <SliceLabel $fontSize={labelFontSize} $hot={hot} $disabled={item.disabled}>
                  <span>{item.label}</span>
                  {item.caption ? (
                    <SliceCaption $fontSize={captionFontSize} $hot={hot}>
                      {item.caption}
                    </SliceCaption>
                  ) : null}
                </SliceLabel>
              </foreignObject>
            ) : null}
          </SliceGroup>
        )
      })}
    </g>
  )
}
