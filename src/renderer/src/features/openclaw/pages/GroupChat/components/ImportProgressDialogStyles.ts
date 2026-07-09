/**
 * 导入进度弹窗样式
 */
import styled, { keyframes, css } from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

/* 弹窗入场动画 */
const scaleIn = keyframes`
  0% {
    opacity: 0;
    transform: scale(0.92) translateY(8px);
  }
  100% {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
`;

/* 进度条shimmer动画 */
const shimmer = keyframes`
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
`;

/* 结果项入场动画 */
const itemFadeIn = keyframes`
  0% {
    opacity: 0;
    transform: translateX(-8px);
  }
  100% {
    opacity: 1;
    transform: translateX(0);
  }
`;

/* 弹窗容器 */
export const ProgressDialogContent = styled.div`
  animation: ${scaleIn} 250ms ease-out;
`;

/* 进度条容器 */
export const ProgressBarWrapper = styled.div`
  height: 6px;
  border-radius: 3px;
  background: ${WhiteColor.CardBg};
  overflow: hidden;
  margin-bottom: 16px;
`;

/* 进度条填充 */
export const ProgressBarFill = styled.div<{
  $percent: number;
  $importing: boolean;
}>`
  height: 100%;
  width: ${(props) => props.$percent}%;
  border-radius: 3px;
  background: ${(props) =>
    props.$importing
      ? `linear-gradient(90deg, ${WhiteColor.Primary} 0%, ${WhiteColor.PrimaryAlpha} 50%, ${WhiteColor.Primary} 100%)`
      : WhiteColor.Primary};
  background-size: ${(props) => (props.$importing ? '200% 100%' : 'auto')};
  ${(props) =>
    props.$importing
      ? css`animation: ${shimmer} 1.5s ease-in-out infinite;`
      : css`animation: none;`}
  transition: width 150ms ease-out;
`;

/* 进度文本 */
export const ProgressText = styled.div`
  display: flex;
  justify-content: space-between;
  margin-bottom: 12px;
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextDesc};
`;

/* 导入项列表 */
export const ImportItemList = styled.div`
  max-height: 240px;
  overflow-y: auto;

  &::-webkit-scrollbar {
    width: 4px;
  }
  &::-webkit-scrollbar-thumb {
    background: ${WhiteColor.BorderColor};
    border-radius: 2px;
  }
`;

/* 导入项 */
export const ImportItem = styled.div<{ $status: string; $index: number }>`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
  font-size: ${FontSize.Small};
  color: ${(props) => {
    switch (props.$status) {
      case 'success':
        return WhiteColor.Primary;
      case 'failed':
        return WhiteColor.Error;
      case 'skipped':
        return WhiteColor.Warning;
      case 'importing':
        return WhiteColor.Primary;
      default:
        return WhiteColor.TextDesc;
    }
  }};
  animation: ${itemFadeIn} 150ms ease-out;
  animation-delay: ${(props) => Math.min(props.$index, 10) * 50}ms;
  animation-fill-mode: both;
`;

/* 导入项名称 */
export const ImportItemName = styled.span`
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: ${FontWeight.Medium};
`;

/* 导入项原因 */
export const ImportItemReason = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextDesc};
  flex-shrink: 0;
`;

/* 汇总区域 */
export const SummaryWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 12px;
  padding: 12px;
  border-radius: 8px;
  background: ${WhiteColor.CardBg};
`;

/* 汇总行 */
export const SummaryRow = styled.div<{
  $type: 'success' | 'skipped' | 'failed';
}>`
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${(props) => {
    switch (props.$type) {
      case 'success':
        return WhiteColor.Primary;
      case 'skipped':
        return WhiteColor.Warning;
      case 'failed':
        return WhiteColor.Error;
    }
  }};
`;

/* 重试按钮已移除，使用 antd Button */
