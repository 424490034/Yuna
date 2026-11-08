// info 桌面拖入转换圆盘
// info 主环按分类分组，悬停分类在外环展开格式；中心圆为打开入口

import { createPortal } from 'react-dom'
import type { FileDropMenuState } from '../../hooks/useFileDropConvert'
import {
  DONUT_CENTER,
  DONUT_HUB_RADIUS,
  DONUT_INNER_RADIUS,
  DONUT_MAIN_CAPTION_FONT_SIZE,
  DONUT_MAIN_LABEL_FONT_SIZE,
  DONUT_MAIN_LABEL_MAX_WIDTH,
  DONUT_OUTER_RADIUS,
  DONUT_POP_OUT,
  DONUT_SIZE,
  DONUT_SLICE_GAP,
  DONUT_SUB_INNER_RADIUS,
  DONUT_SUB_LABEL_FONT_SIZE,
  DONUT_SUB_LABEL_MAX_WIDTH,
  DONUT_SUB_OUTER_RADIUS,
  DONUT_SUB_POP_OUT,
  DONUT_SUB_SLICE_GAP,
} from '../../utils/donutGeometry'
import { CenterHub } from './CenterHub'
import { DonutRing } from './DonutRing'
import { DONUT_PLACEHOLDER_ITEMS, useDonutMenuState } from './hooks/useDonutMenuState'
import { DonutLayer, DonutSvg } from './styles'

// info 弹窗属性
interface FileDropConvertMenuProps {
  /** 菜单状态 */
  menu: FileDropMenuState
  /** 选择格式 */
  onSelectFormat: (formatId: string) => void
  /** 打开原文件 */
  onOpen: () => void
  /** 关闭 */
  onClose: () => void
}

// info 桌面拖入转换圆盘
export function FileDropConvertMenu(props: FileDropConvertMenuProps) {
  const { menu, onSelectFormat, onOpen, onClose } = props
  const state = useDonutMenuState({ menu, onSelectFormat, onClose })

  if (!menu.open) return null

  return createPortal(
    <DonutLayer
      ref={state.layerRef}
      role="dialog"
      aria-label="文件转换"
      style={{
        left: state.center.x - DONUT_SIZE / 2,
        top: state.center.y - DONUT_SIZE / 2,
        width: DONUT_SIZE,
        height: DONUT_SIZE,
      }}
    >
      <DonutSvg
        viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
        width={DONUT_SIZE}
        height={DONUT_SIZE}
        role="group"
        aria-label="转换格式圆盘"
      >
        {!state.hasGroups ? (
          <DonutRing
            cx={DONUT_CENTER}
            cy={DONUT_CENTER}
            innerRadius={DONUT_INNER_RADIUS}
            outerRadius={DONUT_OUTER_RADIUS}
            items={DONUT_PLACEHOLDER_ITEMS}
            gap={DONUT_SLICE_GAP}
            popOut={0}
            labelFontSize={DONUT_MAIN_LABEL_FONT_SIZE}
            captionFontSize={DONUT_MAIN_CAPTION_FONT_SIZE}
            maxLabelWidth={DONUT_MAIN_LABEL_MAX_WIDTH}
            hoveredKey={null}
            onHover={() => undefined}
            onSelect={() => undefined}
            decorative
          />
        ) : (
          <>
            <DonutRing
              cx={DONUT_CENTER}
              cy={DONUT_CENTER}
              innerRadius={DONUT_INNER_RADIUS}
              outerRadius={DONUT_OUTER_RADIUS}
              items={state.mainItems}
              gap={DONUT_SLICE_GAP}
              popOut={DONUT_POP_OUT}
              labelFontSize={DONUT_MAIN_LABEL_FONT_SIZE}
              captionFontSize={DONUT_MAIN_CAPTION_FONT_SIZE}
              maxLabelWidth={DONUT_MAIN_LABEL_MAX_WIDTH}
              hoveredKey={state.hoveredKey}
              onHover={state.handleMainHover}
              onSelect={state.handleMainSelect}
            />
            {state.hasExpandedGroup ? (
              <DonutRing
                cx={DONUT_CENTER}
                cy={DONUT_CENTER}
                innerRadius={DONUT_SUB_INNER_RADIUS}
                outerRadius={DONUT_SUB_OUTER_RADIUS}
                items={state.subItems}
                gap={DONUT_SUB_SLICE_GAP}
                popOut={DONUT_SUB_POP_OUT}
                labelFontSize={DONUT_SUB_LABEL_FONT_SIZE}
                captionFontSize={DONUT_SUB_LABEL_FONT_SIZE}
                maxLabelWidth={DONUT_SUB_LABEL_MAX_WIDTH}
                hoveredKey={state.hoveredKey}
                onHover={state.handleSubHover}
                onSelect={state.handleSubSelect}
                layout="fan"
                parentMid={state.parentMid}
                parentSpan={state.parentSpan}
              />
            ) : null}
          </>
        )}
      </DonutSvg>
      <CenterHub
        size={DONUT_HUB_RADIUS * 2}
        title={state.title}
        subtitle={state.subtitle}
        loading={menu.loading}
        converting={menu.converting}
        onOpen={onOpen}
      />
    </DonutLayer>,
    document.body,
  )
}
