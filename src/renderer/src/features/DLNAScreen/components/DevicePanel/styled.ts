import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/* 设备面板容器 */
export const Panel = styled.aside`
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-radius: 20px;
  padding: 16px;
  background: ${Color.White};
  border: 1px solid ${Color.BorderPrimary};
  box-shadow: 0 12px 28px rgba(44, 104, 255, 0.08);
`;

/* 面板头部 */
export const PanelHeader = styled.div`
  gap: 12px;
  margin-bottom: 12px;
`;

/* 头部操作区 */
export const HeaderActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* 标题 */
export const Title = styled.div`
  margin: 0;
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.Bold};
  font-family: ${FontFamily.system};
  color: ${Color.TextColor};
`;

/* 操作按钮 */
export const ActionButton = styled.button`
  border: 1px solid ${Color.BorderPrimary};
  background: ${Color.Background};
  color: ${Color.TextColor};
  border-radius: 999px;
  padding: 8px 14px;
  font-size: ${FontSize.Small};
  cursor: pointer;
  transition:
    transform 0.2s ease,
    opacity 0.2s ease;

  &:hover {
    transform: translateY(-1px);
  }
`;

/* 面板内容区 */
export const PanelBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-height: 0;
  overflow: auto;
`;

/* 区块容器 */
export const SectionBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

/* 区块标题 */
export const SectionTitle = styled.div`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Bold};
`;

/* 设备卡片 */
export const DeviceCard = styled.button<{ selected?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 6px;
  text-align: left;
  border-radius: 16px;
  border: 1px solid
    ${(props) => (props.selected ? Color.Primary : Color.BorderPrimary)};
  background: ${(props) =>
    props.selected ? Color.BackgroundBlue : Color.White};
  padding: 14px;
  cursor: pointer;
  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease;

  &:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 10px 20px rgba(44, 104, 255, 0.08);
  }

  &:disabled {
    cursor: wait;
    opacity: 0.72;
  }
`;

/* 设备卡片顶部行 */
export const DeviceTopRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

/* 设备名称 */
export const DeviceName = styled.div`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
`;

/* 设备元信息 */
export const DeviceMeta = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  word-break: break-all;
`;

/* 标签组 */
export const TagGroup = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`;

/* 标签 */
export const Tag = styled.span`
  padding: 4px 10px;
  border-radius: 999px;
  background: ${Color.PrimaryLight};
  color: ${Color.ActionsColor};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

/* 状态标签 */
export const StateTag = styled.span<{ $online?: boolean }>`
  padding: 4px 10px;
  border-radius: 999px;
  background: ${(props) =>
    props.$online === false ? Color.BackgroundRed : Color.PrimaryLight};
  color: ${(props) =>
    props.$online === false
      ? Color.TextRed
      : props.$online
        ? Color.Success
        : Color.TextSecondary};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

/* 移除按钮 */
export const RemoveButton = styled.span`
  flex-shrink: 0;
  border-radius: 999px;
  padding: 4px 8px;
  background: ${Color.Background};
  color: ${Color.TextSecondary};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

/* 空状态 */
export const EmptyState = styled.div`
  padding: 24px 12px;
  text-align: center;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;
