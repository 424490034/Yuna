/**
 * 仓库导入面板样式
 */
import styled, { keyframes } from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

/* 扫描结果展开动画 */
const expandResults = keyframes`
  0% {
    opacity: 0;
    transform: translateY(-8px);
  }
  100% {
    opacity: 1;
    transform: translateY(0);
  }
`;

/* 面板容器 */
export const RepoImportPanelWrapper = styled.div`
  padding: 16px;
  border-radius: 12px;
  background: ${WhiteColor.CardBg};
  border: 1px solid ${WhiteColor.BorderColorTwo};
`;

/* 目录输入行 */
export const ScanRow = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
`;

/* 文件夹输入框容器（占满剩余空间） */
export const FolderInputWrapper = styled.div`
  flex: 1;
`;

/* 扫描按钮已移除，使用 antd Button */

/* 扫描结果区域 */
export const ScanResultArea = styled.div`
  margin-top: 12px;
  max-height: 320px;
  overflow-y: auto;
  animation: ${expandResults} 200ms ease-out;

  &::-webkit-scrollbar {
    width: 4px;
  }
  &::-webkit-scrollbar-thumb {
    background: ${WhiteColor.BorderColor};
    border-radius: 2px;
  }
`;

/* 格式检测标签 */
export const FormatTag = styled.span`
  display: inline-block;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.Primary};
  background: ${WhiteColor.PrimaryLight};
  margin-bottom: 8px;
`;

/* 空状态 */
export const EmptyState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px;
  color: ${WhiteColor.TextDesc};
  font-size: ${FontSize.Small};
`;

/* 错误提示 */
export const ErrorTip = styled.div`
  margin-top: 8px;
  padding: 4px 8px;
  border-radius: 6px;
  background: ${WhiteColor.BackgroundRed};
  color: ${WhiteColor.Error};
  font-size: ${FontSize.XSmall};
`;
