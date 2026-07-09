import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/* 面板容器 */
export const Panel = styled.section`
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;
  border-radius: 20px;
  background: ${Color.White};
  border: 1px solid ${Color.BorderPrimary};
  box-shadow: 0 12px 28px rgba(44, 104, 255, 0.08);
`;

/* 面板头部 */
export const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

/* 头部右侧 */
export const HeaderRight = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* 标题 */
export const Title = styled.h3`
  margin: 0;
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.Bold};
  font-family: ${FontFamily.system};
  color: ${Color.TextColor};
`;

/* 状态文本 */
export const StateText = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.ActionsColor};
  font-weight: ${FontWeight.Medium};
`;

/* 刷新按钮 */
export const RefreshButton = styled.button`
  border: none;
  border-radius: 999px;
  background: ${Color.BackgroundBlue};
  color: ${Color.ActionsColor};
  padding: 5px 12px;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  cursor: pointer;

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
`;

/* 播放列表信息区块 */
export const PlaylistInfoSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 14px;
  background: ${Color.Background};
  border: 1px solid ${Color.BorderPrimary};
`;

/* 播放列表信息行 */
export const PlaylistInfoRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* 播放列表标签 */
export const PlaylistLabel = styled.span`
  flex-shrink: 0;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextSecondary};
  min-width: 60px;
`;

/* 播放列表值 */
export const PlaylistValue = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 按钮行 */
export const ButtonRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
`;

/* 操作按钮 */
export const ActionButton = styled.button`
  border: none;
  border-radius: 999px;
  background: ${Color.BackgroundBlue};
  color: ${Color.ActionsColor};
  padding: 9px 14px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  cursor: pointer;

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
`;

/* 音量行 */
export const VolumeRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

/* 音量标签 */
export const VolumeLabel = styled.div`
  color: ${Color.TextColor};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
`;

/* 音量滑块 */
export const VolumeRange = styled.input`
  width: 100%;
`;

/* 提示文本 */
export const Hint = styled.div`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;
