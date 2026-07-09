/**
 * 扫描结果样式
 */
import styled, { keyframes } from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

/* 分类组展开动画 */
const categoryExpand = keyframes`
  0% {
    opacity: 0;
    transform: translateY(-4px);
  }
  100% {
    opacity: 1;
    transform: translateY(0);
  }
`;

/* 分类组容器 */
export const CategoryGroupWrapper = styled.div`
  margin-bottom: 8px;
  animation: ${categoryExpand} 150ms ease-out;
`;

/* 分类组标题 */
export const CategoryHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 0;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Bold};
  color: ${WhiteColor.TextPrimary};
  cursor: pointer;
  user-select: none;
`;

/* 分类组内容 */
export const CategoryContent = styled.div<{ $expanded: boolean }>`
  overflow: hidden;
  max-height: ${(props) => (props.$expanded ? '1000px' : '0')};
  opacity: ${(props) => (props.$expanded ? 1 : 0)};
  transition: all 200ms ease-out;
`;

/* Agent项容器 */
export const AgentItemWrapper = styled.div<{
  $isChecked: boolean;
  $isDuplicate: boolean;
  $isOverLimit: boolean;
}>`
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 4px 8px;
  border-radius: 8px;
  background: ${(props) =>
    props.$isChecked ? WhiteColor.PrimaryLight : 'transparent'};
  opacity: ${(props) => (props.$isOverLimit ? 0.5 : 1)};
  cursor: ${(props) => (props.$isOverLimit ? 'not-allowed' : 'pointer')};
  transition: all 150ms ease-out;

  &:hover {
    background: ${WhiteColor.PrimaryLight};
  }

  &:focus-visible {
    outline: 2px solid ${WhiteColor.Primary};
    outline-offset: -2px;
  }
`;

/* Agent名称 */
export const AgentName = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextPrimary};
  flex-shrink: 0;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* Agent描述 */
export const AgentDesc = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextDesc};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
`;

/* 重复标记 */
export const DuplicateTag = styled.span`
  display: inline-block;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.Warning};
  background: ${WhiteColor.BackgroundRed};
  margin-left: 4px;
  flex-shrink: 0;
`;

/* 选择栏 */
export const SelectionBarWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 0;
  border-top: 1px solid ${WhiteColor.BorderColorTwo};
  margin-top: 8px;
`;

/* 选择统计 */
export const SelectionCount = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextDesc};
`;

/* 操作按钮组 */
export const SelectionActions = styled.div`
  display: flex;
  gap: 8px;
`;

/* 小按钮 */
export const SmallButton = styled.button`
  padding: 2px 8px;
  border: 1px solid ${WhiteColor.BorderColorTwo};
  border-radius: 4px;
  background: transparent;
  color: ${WhiteColor.TextPrimary};
  font-size: ${FontSize.XSmall};
  cursor: pointer;
  transition: all 150ms ease-out;

  &:hover {
    background: ${WhiteColor.PrimaryLight};
    border-color: ${WhiteColor.Primary};
    color: ${WhiteColor.Primary};
  }
`;

/* 导入按钮（根据可导入状态切换样式） */
export const ImportButton = styled.button<{ $canImport: boolean }>`
  padding: 2px 8px;
  border: 1px solid
    ${(props) =>
      props.$canImport ? WhiteColor.Primary : WhiteColor.BorderColorTwo};
  border-radius: 4px;
  background: ${(props) =>
    props.$canImport ? WhiteColor.Primary : 'transparent'};
  color: ${(props) =>
    props.$canImport ? WhiteColor.White : WhiteColor.TextDesc};
  font-size: ${FontSize.XSmall};
  cursor: ${(props) => (props.$canImport ? 'pointer' : 'not-allowed')};
  transition: all 150ms ease-out;

  &:hover {
    ${(props) =>
      props.$canImport &&
      `
      opacity: 0.9;
    `}
  }
`;

/* 空状态提示 */
export const EmptyAgentTip = styled.div`
  padding: 16px 0;
  text-align: center;
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextDesc};
`;

/* 配额提示 */
export const QuotaTip = styled.div<{ $warning: boolean }>`
  padding: 4px 0;
  font-size: ${FontSize.XSmall};
  color: ${(props) =>
    props.$warning ? WhiteColor.Warning : WhiteColor.TextDesc};
  margin-bottom: 4px;
`;
