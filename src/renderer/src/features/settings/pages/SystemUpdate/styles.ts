import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/** 状态色调 */
export type StatusTone = 'primary' | 'success' | 'warning' | 'muted';

/** 根据色调选择前景色 */
export const toneColor = (tone: StatusTone): string => {
  if (tone === 'success') return Color.SettingsSuccess;
  if (tone === 'warning') return Color.SettingsWarning;
  if (tone === 'primary') return Color.Primary;
  return Color.SettingsTextSecondary;
};

/** 根据色调选择浅底色 */
export const toneBackground = (tone: StatusTone): string => {
  if (tone === 'success') return Color.SettingsSuccessBg;
  if (tone === 'warning') return Color.SettingsWarningBg;
  if (tone === 'primary') return Color.SettingsPrimaryTint;
  return Color.SettingsSurfaceMuted;
};

/** 页面容器：沿用设置页卡片宽度 */
export const Wrapper = styled.div`
  width: min(96%, 1000px);
  margin: 0 7px !important;
  display: flex;
  flex-direction: column;
  gap: 16px;

  .ant-btn {
    min-width: 88px;
    padding: 6px 16px !important;
    white-space: nowrap;
  }
`;

/** 页面标题区 */
export const PageHeader = styled.header`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

/** 页面说明 */
export const SubTitle = styled.p`
  font-size: ${FontSize.Small};
  line-height: 1.6;
  color: ${Color.SettingsTextSecondary};
`;

/** 统一卡片表面 */
export const SurfaceCard = styled.section`
  border-radius: 8px;
  border: 1px solid ${Color.SettingsBorder};
  background: ${Color.SettingsSurface};
  box-shadow: 0 1px 2px ${Color.CardShadow};
`;

/** 顶部版本与状态卡 */
export const HeroCard = styled(SurfaceCard)`
  display: flex;
  align-items: center;
  gap: 20px;
  flex-wrap: wrap;
  padding: 22px 24px !important;
`;

/** 更新插画 */
export const HeroIllustration = styled.img`
  width: 84px;
  height: 84px;
  object-fit: contain;
  flex-shrink: 0;
`;

/** 版本与状态信息 */
export const HeroBody = styled.div`
  flex: 1;
  min-width: 220px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 产品标识 */
export const Eyebrow = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.Primary};
`;

/** 版本行 */
export const VersionRow = styled.div`
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
`;

/** 版本说明 */
export const VersionLabel = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.SettingsTextSecondary};
`;

/** 当前版本号 */
export const VersionValue = styled.span`
  font-size: ${FontSize.XXXLarge};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextPrimary};
  line-height: 1.25;
`;

/** 实时状态行 */
export const StatusRow = styled.div<{ $tone: StatusTone }>`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.Menu};
  color: ${(props) => toneColor(props.$tone)};
`;

/** 顶部操作区 */
export const HeroAction = styled.div`
  flex-shrink: 0;
  margin-left: auto !important;
`;
