import React, { memo, ReactElement, useCallback } from 'react'
import styled from 'styled-components'

/** 统一颜色列表 */
export const UNIFIED_COLORS = [
  '#000000',
  '#ffffff',
  '#ee5126',
  '#fceb4d',
  '#90e746',
  '#51c0fa',
  '#7a7a7a',
  '#2c68ff',
] as const

/** 颜色选择器属性 */
export interface ColorPickerProps {
  /** 当前选中颜色 */
  value: string
  /** 颜色变更回调 */
  onChange: (color: string) => void
}

/** 统一颜色选择器 - 替代原有的ScreenshotsColor和FontColorItem */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default memo(function ColorPicker({ value, onChange }: ColorPickerProps): ReactElement<any> {
  /** 点击颜色项 */
  const onClick = useCallback(
    (color: string) => {
      onChange(color)
    },
    [onChange],
  )

  return (
    <ColorPickerContainer>
      {UNIFIED_COLORS.map((color) => (
        <ColorItem
          key={color}
          style={{ backgroundColor: color }}
          $active={value === color}
          $isWhite={color === '#ffffff'}
          onClick={() => onClick(color)}
        />
      ))}
    </ColorPickerContainer>
  )
})

const ColorPickerContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 0;
`

const ColorItem = styled.div<{ $active: boolean; $isWhite: boolean }>`
  width: 20px;
  height: 20px;
  border-radius: 4px;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
  border: 1px solid ${(props) => (props.$isWhite ? 'rgba(255, 255, 255, 0.3)' : 'transparent')};
  box-shadow: ${(props) =>
    props.$active
      ? `0 0 0 2px rgba(81, 192, 250, 0.6), inset 0 0 0 1px rgba(255, 255, 255, 0.2)`
      : props.$isWhite
        ? 'inset 0 0 0 1px rgba(0, 0, 0, 0.15)'
        : 'none'};
  transform: ${(props) => (props.$active ? 'scale(1.15)' : 'scale(1)')};

  &:hover {
    transform: scale(1.1);
    box-shadow: 0 0 6px rgba(255, 255, 255, 0.3);
  }
`
