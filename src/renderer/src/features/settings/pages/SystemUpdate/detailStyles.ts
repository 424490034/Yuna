import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import {
  SurfaceCard,
  toneBackground,
  toneColor,
  type StatusTone,
} from './styles';

/** 更新详情卡 */
export const NoticeCard = styled(SurfaceCard)`
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding: 18px 20px 20px !important;
`;

/** 状态图标底板 */
export const NoticeIcon = styled.span<{ $tone: StatusTone }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  flex-shrink: 0;
  border-radius: 10px;
  font-size: ${FontSize.XLarge};
  color: ${(props) => toneColor(props.$tone)};
  background: ${(props) => toneBackground(props.$tone)};
`;

/** 详情内容区 */
export const NoticeBody = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

/** 详情标题 */
export const NoticeTitle = styled.h3`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextPrimary};
  line-height: 1.5;
`;

/** 详情正文 */
export const NoticeDesc = styled.p`
  font-size: ${FontSize.Small};
  line-height: 1.65;
  color: ${Color.SettingsTextSecondary};
  overflow-wrap: anywhere;
`;

/** 发布说明（保留换行） */
export const ReleaseNotes = styled(NoticeDesc)`
  white-space: pre-wrap;
`;

/** 详情操作区 */
export const NoticeActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 2px !important;
`;

/** 下载进度轨道 */
export const ProgressTrack = styled.div`
  height: 8px;
  border-radius: 999px;
  overflow: hidden;
  background: ${Color.SettingsSurfaceMuted};
`;

/** 下载进度填充 */
export const ProgressFill = styled.div<{ $percent: number }>`
  height: 100%;
  width: ${(props) => props.$percent}%;
  border-radius: inherit;
  background: ${Color.Primary};
  transition: width 0.2s ease;
`;

/** 下载进度附注 */
export const ProgressMeta = styled.div`
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 16px;
  font-size: ${FontSize.Small};
  color: ${Color.SettingsTextSecondary};
  font-variant-numeric: tabular-nums;
`;

/** 设置分组 */
export const SettingsSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 4px !important;
`;

/** 分组标题 */
export const SectionTitle = styled.h3`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextPrimary};
`;

/** 更新偏好卡 */
export const SettingsCard = styled(SurfaceCard)`
  overflow: hidden;
`;

/** 设置行 */
export const SettingRow = styled.div`
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 16px 20px !important;
`;

/** 设置行文字区 */
export const RowBody = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/** 设置行标题 */
export const RowTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
`;

/** 设置行说明 */
export const RowDescription = styled.p`
  font-size: ${FontSize.Small};
  line-height: 1.55;
  color: ${Color.SettingsTextSecondary};
`;

/** 设置行分隔线 */
export const RowDivider = styled.div`
  height: 1px;
  margin: 0 20px !important;
  background: ${Color.SettingsBorder};
`;

/** 设置保存错误提示 */
export const SettingsError = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.SettingsWarning};
`;
