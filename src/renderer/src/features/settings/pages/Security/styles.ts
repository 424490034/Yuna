import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/** 页面容器：继承设置页卡片容器宽度，垂直布局 */
export const Wrapper = styled.div`
  width: min(96%, 1000px);
  margin: 0 7px !important;
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

/** 页面头部：标题与说明在左，签发按钮在右 */
export const Header = styled.header`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px 24px;
  margin-bottom: 2px;
`;

/** 头部左侧：标题与说明 */
export const HeaderText = styled.div`
  flex: 1;
  min-width: 240px;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

/** 头部操作区：避免签发按钮被说明文字挤压 */
export const HeaderAction = styled.div`
  flex-shrink: 0;
  padding-top: 2px;
`;

/** 页面标题 */
export const Title = styled.div`
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextPrimary};
  line-height: 1.4;
`;

/** 页面副标题说明 */
export const SubTitle = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.SettingsTextSecondary};
  line-height: 1.6;
`;

/** 统计区：两张等宽档案计数卡 */
export const SummaryGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
`;

/** 单张统计卡 */
export const SummaryCard = styled.div`
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
  border-radius: 8px;
  border: 1px solid ${Color.SettingsBorder};
  background: ${Color.SettingsSurface};
  box-shadow: 0 1px 2px ${Color.CardShadow};
`;

/** 统计卡状态图标底板 */
export const SummaryIcon = styled.span<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 42px;
  height: 42px;
  border-radius: 10px;
  font-size: ${FontSize.XLarge};
  color: ${(props) => (props.$active ? Color.SettingsSuccess : Color.SettingsWarning)};
  background: ${(props) =>
    props.$active ? Color.SettingsSuccessBg : Color.SettingsWarningBg};
`;

/** 统计卡文字区 */
export const SummaryBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

/** 统计项名称 */
export const SummaryLabel = styled.div`
  font-size: ${FontSize.Menu};
  color: ${Color.SettingsTextSecondary};
`;

/** 统计数字与单位行 */
export const SummaryValueRow = styled.div`
  display: flex;
  align-items: baseline;
  gap: 6px;
`;

/** 统计数字 */
export const SummaryCount = styled.span`
  font-size: ${FontSize.XXXXLarge};
  line-height: 1;
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextPrimary};
  font-variant-numeric: tabular-nums;
`;

/** 统计数字单位 */
export const SummaryUnit = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.SettingsTextSecondary};
`;

/** 内容面板：列表与空态统一承载 */
export const Panel = styled.section`
  width: 100%;
  overflow: hidden;
  border-radius: 8px;
  border: 1px solid ${Color.SettingsBorder};
  background: ${Color.SettingsSurface};
  box-shadow: 0 1px 2px ${Color.CardShadow};
`;

/** 内容面板标题栏 */
export const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 20px;
  border-bottom: 1px solid ${Color.SettingsBorder};
`;

/** 内容面板标题 */
export const PanelTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextPrimary};
`;

/** 内容面板档案数量 */
export const PanelCount = styled.span`
  padding: 2px 8px;
  border-radius: 999px;
  background: ${Color.SettingsSurfaceMuted};
  font-size: ${FontSize.XSmall};
  color: ${Color.SettingsTextSecondary};
  white-space: nowrap;
`;

/** 档案列表 */
export const RowList = styled.div`
  display: flex;
  flex-direction: column;
`;

/** 档案列表行 */
export const BindRow = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 20px;
  border-bottom: 1px solid ${Color.SettingsBorder};
  transition: background 0.2s ease;

  &:last-child {
    border-bottom: none;
  }

  &:hover {
    background: ${Color.SettingsSurfaceMuted};
  }
`;

/** 档案状态图标 */
export const BindIcon = styled.span<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border-radius: 9px;
  font-size: ${FontSize.Large};
  color: ${(props) => (props.$active ? Color.SettingsSuccess : Color.SettingsWarning)};
  background: ${(props) =>
    props.$active ? Color.SettingsSuccessBg : Color.SettingsWarningBg};
`;

/** 档案中部内容 */
export const BindInfo = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
`;

/** 档案名称与状态行 */
export const BindTitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
`;

/** 档案名称 */
export const BindName = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 档案元信息行 */
export const BindMeta = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: ${FontSize.Small};
  color: ${Color.SettingsTextSecondary};
`;

/** 档案创建日期 */
export const BindDate = styled.span`
  color: ${Color.SettingsTextSecondary};
`;

/** 档案行右侧操作区 */
export const CardActions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

/** 状态标签：已签发为绿色，待签发为橙色 */
export const StatusTag = styled.span<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  line-height: 1.5;
  white-space: nowrap;
  color: ${(props) => (props.$active ? Color.SettingsSuccess : Color.SettingsWarning)};
  background: ${(props) =>
    props.$active ? Color.SettingsSuccessBg : Color.SettingsWarningBg};

  &::before {
    content: '';
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
  }
`;

/** 空态与加载态容器 */
export const EmptyState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 280px;
  padding: 40px 24px;
  text-align: center;
`;

/** 空态图标底板 */
export const EmptyIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  margin-bottom: 4px;
  border-radius: 14px;
  font-size: 26px;
  color: ${Color.Primary};
  background: ${Color.SettingsPrimaryTint};
`;

/** 空态标题 */
export const EmptyTitle = styled.div`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextPrimary};
`;

/** 空态说明 */
export const EmptyDescription = styled.p`
  max-width: 440px;
  font-size: ${FontSize.Small};
  color: ${Color.SettingsTextSecondary};
  line-height: 1.6;
`;
