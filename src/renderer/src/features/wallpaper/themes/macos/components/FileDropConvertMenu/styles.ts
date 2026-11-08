// info 桌面拖入转换圆盘样式
// info 复用 macOS 主题玻璃变量，明暗主题自适应

import styled, { keyframes } from 'styled-components'
import { FontSize } from '../../../../../../styles/FontSize'
import { FontWeight } from '../../../../../../styles/FontWeight'

// info 加载旋转动画
const spin = keyframes`
  to {
    transform: rotate(360deg);
  }
`

// info 圆盘定位层
export const DonutLayer = styled.div`
  position: fixed;
  z-index: 9999;
  pointer-events: none;
`

// info 圆盘 SVG
export const DonutSvg = styled.svg`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  filter: drop-shadow(0 18px 36px var(--theme-window-shadow));
`

// info 单个切片
export const SliceGroup = styled.g<{ $decorative?: boolean }>`
  pointer-events: ${(props) => (props.$decorative ? 'none' : 'auto')};
  cursor: ${(props) => (props.$decorative ? 'default' : 'pointer')};
  outline: none;
  transition: transform 0.12s ease;

  &:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
    filter: drop-shadow(0 0 4px var(--theme-accent));
  }

  &[aria-disabled='true'] {
    cursor: default;
  }
`

// info 切片底色
export const SlicePath = styled.path`
  transition: opacity 0.12s ease;
`

// info 悬停强调层
export const AccentPath = styled.path`
  pointer-events: none;
`

// info 切片标签
export const SliceLabel = styled.div<{ $fontSize: string; $hot: boolean; $disabled?: boolean }>`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 2px;
  box-sizing: border-box;
  text-align: center;
  font-size: ${(props) => props.$fontSize};
  font-weight: ${FontWeight.SemiBold};
  line-height: 1.05;
  color: ${(props) =>
    props.$hot ? 'var(--theme-on-accent)' : 'var(--theme-text-primary)'};
  opacity: ${(props) => (props.$disabled ? 0.45 : 1)};
  overflow: hidden;
  word-break: break-word;
`

// info 切片副文案
export const SliceCaption = styled.span<{ $fontSize: string; $hot: boolean }>`
  font-size: ${(props) => props.$fontSize};
  font-weight: ${FontWeight.Medium};
  line-height: 1.1;
  color: ${(props) =>
    props.$hot ? 'var(--theme-on-accent)' : 'var(--theme-text-secondary)'};
  opacity: 0.9;
  white-space: nowrap;
`

// info 中心圆（整圆即打开入口）
export const HubButton = styled.button<{ $size: number }>`
  position: absolute;
  left: 50%;
  top: 50%;
  width: ${(props) => `${props.$size}px`};
  height: ${(props) => `${props.$size}px`};
  transform: translate(-50%, -50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 10px;
  box-sizing: border-box;
  border-radius: 50%;
  border: 1px solid var(--theme-glass-border);
  background: var(--theme-donut-surface);
  backdrop-filter: var(--theme-glass-backdrop) saturate(1.3);
  -webkit-backdrop-filter: var(--theme-glass-backdrop) saturate(1.3);
  box-shadow: 0 14px 32px var(--theme-window-shadow);
  color: var(--theme-text-primary);
  cursor: pointer;
  pointer-events: auto;
  text-align: center;

  &:hover:not(:disabled) {
    border-color: var(--theme-accent);
  }

  &:disabled {
    cursor: default;
  }
`

// info 中心圆标题
export const HubTitle = styled.span`
  max-width: 100%;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.SemiBold};
  line-height: 1.15;
  word-break: break-word;
`

// info 中心圆副标题
export const HubSubtitle = styled.span`
  max-width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-size: ${FontSize.XXSmall};
  font-weight: ${FontWeight.Medium};
  line-height: 1.2;
  color: var(--theme-text-secondary);

  & > span {
    min-width: 0;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    word-break: break-word;
  }
`

// info 中心圆打开提示
export const HubOpen = styled.span`
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: ${FontSize.XXSmall};
  font-weight: ${FontWeight.SemiBold};
  color: var(--theme-accent);
`

// info 加载指示器
export const Spinner = styled.span`
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 2px solid var(--theme-component-divider);
  border-top-color: var(--theme-accent);
  animation: ${spin} 0.8s linear infinite;
`
