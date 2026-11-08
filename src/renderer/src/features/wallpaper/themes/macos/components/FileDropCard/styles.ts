// info 桌面拖入提示样式
// info 复用 macOS 主题玻璃变量，明暗主题自适应

import styled from 'styled-components'
import { FontSize } from '../../../../../../styles/FontSize'
import { FontWeight } from '../../../../../../styles/FontWeight'

// info 拖拽捕获层（抹平 antd 拖拽态背景，避免遮挡壁纸）
export const CaptureLayer = styled.div`
  & .ant-upload-wrapper .ant-upload-drag,
  & .ant-upload-wrapper .ant-upload-drag:hover,
  & .ant-upload-wrapper .ant-upload-drag.ant-upload-drag-hover {
    background-color: transparent;
    border-color: transparent;
  }
`

// info 拖拽提示遮罩
export const DropHintOverlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 9000;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  background: var(--theme-overlay);
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
`

// info 拖拽提示玻璃卡片
export const DropHintCard = styled.div`
  width: 360px;
  max-width: calc(100vw - 48px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 30px 32px 28px;
  border-radius: 24px;
  border: 1px solid var(--theme-glass-border);
  background: var(--theme-glass-bg);
  backdrop-filter: var(--theme-glass-backdrop) saturate(1.3);
  -webkit-backdrop-filter: var(--theme-glass-backdrop) saturate(1.3);
  box-shadow: 0 24px 64px var(--theme-window-shadow);
  color: var(--theme-text-primary);
  text-align: center;

  html[data-theme='dark'] & {
    background: var(--theme-window-surface-strong);
  }
`

// info 拖拽提示图标底
export const DropHintIcon = styled.div`
  width: 64px;
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 18px;
  background: var(--theme-component-bg);
`

// info 拖拽提示标题
export const DropHintTitle = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.SemiBold};
  line-height: 1.35;
`

// info 拖拽提示说明
export const DropHintText = styled.span`
  font-size: ${FontSize.Small};
  line-height: 1.55;
  color: var(--theme-text-secondary);
`
