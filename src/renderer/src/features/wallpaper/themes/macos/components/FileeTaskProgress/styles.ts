// info 壁纸窗口文件转换进度框样式
// info 复用 macOS 主题玻璃变量，明暗主题自适应

import styled, { keyframes } from 'styled-components'
import { FontSize } from '../../../../../../styles/FontSize'
import { FontWeight } from '../../../../../../styles/FontWeight'

// info 旋转动画
const spin = keyframes`
  to {
    transform: rotate(360deg);
  }
`

// info 进度条往复动画
const slide = keyframes`
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(300%);
  }
`

// info 进度框堆叠容器（右上角，不抢交互）
export const ProgressStack = styled.div`
  position: fixed;
  top: 24px;
  right: 24px;
  z-index: 9200;
  display: flex;
  flex-direction: column;
  gap: 10px;
  pointer-events: none;
`

// info 单个任务进度框
export const ProgressCard = styled.div`
  width: 300px;
  max-width: calc(100vw - 48px);
  padding: 12px 14px 10px;
  border-radius: 14px;
  border: 1px solid var(--theme-glass-border);
  background: var(--theme-glass-bg);
  backdrop-filter: var(--theme-glass-backdrop) saturate(1.3);
  -webkit-backdrop-filter: var(--theme-glass-backdrop) saturate(1.3);
  box-shadow: 0 14px 40px var(--theme-window-shadow);
  color: var(--theme-text-primary);

  html[data-theme='dark'] & {
    background: var(--theme-window-surface-strong);
  }
`

// info 主体行
export const ProgressRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`

// info 环形加载指示
export const ProgressSpinner = styled.span`
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid var(--theme-glass-border);
  border-top-color: var(--theme-accent);
  animation: ${spin} 0.9s linear infinite;
`

// info 文案区
export const ProgressText = styled.div`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
`

// info 任务标题
export const ProgressTitle = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.SemiBold};
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`

// info 任务说明
export const ProgressSubtitle = styled.span`
  font-size: ${FontSize.XSmall};
  line-height: 1.35;
  color: var(--theme-text-secondary);
`

// info 进度条轨道
export const ProgressTrack = styled.div`
  position: relative;
  margin-top: 10px;
  height: 3px;
  border-radius: 2px;
  overflow: hidden;
  background: var(--theme-glass-border);
`

// info 进度条游标
export const ProgressBar = styled.span`
  position: absolute;
  top: 0;
  left: 0;
  width: 33%;
  height: 100%;
  border-radius: 2px;
  background: var(--theme-accent);
  animation: ${slide} 1.4s ease-in-out infinite;
`
