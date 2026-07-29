import React, { memo, ReactElement } from 'react'
import styled from 'styled-components'
import ColorPicker from './ColorPicker'
import ScreenshotsSize from '../ScreenshotsSize'

/** 属性面板属性 */
export interface PropertyPanelProps {
  /** 当前操作类型 */
  operation: string | undefined
  /** 画笔/箭头/矩形/椭圆 粗细 */
  size: number
  /** 画笔/箭头/矩形/椭圆 颜色 */
  color: string
  /** 粗细变更回调 */
  onSizeChange: (size: number) => void
  /** 颜色变更回调 */
  onColorChange: (color: string) => void
  /** 字体大小(仅Text) */
  fontSize?: number
  /** 字体大小变更回调(仅Text) */
  onFontSizeChange?: (size: number) => void
  /** 字体颜色(仅Text) */
  fontColor?: string
  /** 字体颜色变更回调(仅Text) */
  onFontColorChange?: (color: string) => void
  /** 马赛克块大小 */
  mosaicSize?: number
  /** 马赛克块大小变更回调 */
  onMosaicSizeChange?: (size: number) => void
}

/** 属性面板 - 工具栏下方新开一行显示当前工具的属性 */
export default memo(function PropertyPanel({
  operation,
  size,
  color,
  onSizeChange,
  onColorChange,
  fontSize,
  onFontSizeChange,
  fontColor,
  onFontColorChange,
  mosaicSize,
  onMosaicSizeChange,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
}: PropertyPanelProps): ReactElement<any> | null {
  /** 画笔类工具(画笔/箭头/矩形/椭圆) */
  if (['Brush', 'Arrow', 'Rectangle', 'Ellipse'].includes(operation ?? '')) {
    return (
      <PropertyPanelContainer>
        <PropertyGroup>
          <PropertyLabel>粗细</PropertyLabel>
          <ScreenshotsSize value={size} onChange={onSizeChange} />
        </PropertyGroup>
        <PropertyDivider />
        <PropertyGroup>
          <PropertyLabel>颜色</PropertyLabel>
          <ColorPicker value={color} onChange={onColorChange} />
        </PropertyGroup>
      </PropertyPanelContainer>
    )
  }

  /** 文本工具 */
  if (operation === 'Text') {
    return (
      <PropertyPanelContainer>
        <PropertyGroup>
          <PropertyLabel>字号</PropertyLabel>
          <FontSizeSelect value={fontSize ?? 18} onChange={(e) => onFontSizeChange?.(Number(e.target.value))}>
            {[12, 14, 16, 18, 20, 24, 28, 32, 36, 48].map((s) => (
              <option key={s} value={s}>
                {s}px
              </option>
            ))}
          </FontSizeSelect>
        </PropertyGroup>
        <PropertyDivider />
        <PropertyGroup>
          <PropertyLabel>颜色</PropertyLabel>
          <ColorPicker value={fontColor ?? '#000000'} onChange={(c) => onFontColorChange?.(c)} />
        </PropertyGroup>
      </PropertyPanelContainer>
    )
  }

  /** 马赛克工具 */
  if (operation === 'Mosaic') {
    return (
      <PropertyPanelContainer>
        <PropertyGroup>
          <PropertyLabel>块大小</PropertyLabel>
          <ScreenshotsSize value={mosaicSize ?? 3} onChange={(s) => onMosaicSizeChange?.(s)} />
        </PropertyGroup>
      </PropertyPanelContainer>
    )
  }

  return null
})

const PropertyPanelContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 12px;
  background: rgba(30, 30, 30, 0.92);
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 0 0 8px 8px;
`

const PropertyGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`

const PropertyLabel = styled.span`
  color: rgba(255, 255, 255, 0.6);
  font-size: 12px;
  white-space: nowrap;
`

const PropertyDivider = styled.div`
  width: 1px;
  height: 20px;
  background: rgba(255, 255, 255, 0.15);
`

const FontSizeSelect = styled.select`
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 12px;
  cursor: pointer;
  outline: none;

  &:hover {
    background: rgba(255, 255, 255, 0.15);
  }

  option {
    background: #333;
    color: #fff;
  }
`
