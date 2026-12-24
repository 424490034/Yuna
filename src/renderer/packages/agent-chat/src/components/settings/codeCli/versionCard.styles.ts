// info 版本状态卡样式（卡片容器 / 头部 / 名称 / 版本 / 按钮区 / 提示行 / gateway 区）
import styled from 'styled-components';
import { FontSize } from '../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { codeCliTheme } from './codeCliTheme';

// info 卡片容器
export const CardWrapper = styled.div`
  border: 1px solid ${codeCliTheme.borderDefault};
  border-radius: ${codeCliTheme.radiusCard};
  background: ${codeCliTheme.bgSurface};
  padding: 18px 22px;
`;

// info 卡片头部行
export const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 14px;
`;

// info 工具图标容器
export const ToolIcon = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  color: ${codeCliTheme.accent};
  font-size: ${FontSize.Large};
`;

// info 名称与版本信息区
export const InfoArea = styled.div`
  flex: 1;
  min-width: 0;
`;

// info 工具名称行
export const NameRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

// info 工具名称
export const ToolName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${codeCliTheme.textPrimary};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info 已是最新徽标
export const UpToDateBadge = styled.span`
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: ${FontSize.XXSmall};
  color: ${codeCliTheme.success};
  background: ${codeCliTheme.successSoft};
`;

// info 最新版本未知徽标（中性色：查询失败/无数据，非异常状态）
export const LatestUnknownBadge = styled.span`
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: ${FontSize.XXSmall};
  color: ${codeCliTheme.textSecondary};
  background: ${codeCliTheme.bgHover};
`;

// info 事实徽标（警示色：broken 安装异常）
export const FactBadgeWarning = styled.span`
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: ${FontSize.XXSmall};
  color: ${codeCliTheme.warning};
  background: ${codeCliTheme.warningSoft};
`;

// info 版本信息行
export const VersionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
`;

// info 版本号（等宽字体）
export const VersionText = styled.span`
  font-family: ${codeCliTheme.fontMono};
`;

// info 可升级版本号（警告色高亮）
export const UpgradeVersion = styled.span`
  display: flex;
  align-items: center;
  gap: 4px;
  font-family: ${codeCliTheme.fontMono};
  color: ${codeCliTheme.warning};
`;

// info 按钮区
export const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
`;

// info 启动按钮外层包裹（disabled 按钮不触发 pointer 事件，用 span 承载 tooltip hover）
export const LaunchBtnWrap = styled.span`
  display: inline-flex;
`;

// info 底部安装中提示（进度条 + 文案纵向排列）
export const InstallingRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 14px;
  font-size: ${FontSize.Small};
  color: ${codeCliTheme.textSecondary};
`;

// info 底部安装中提示文案
export const InstallingText = styled.div``;

// info 底部错误提示（点击查看完整详情）
export const ErrorRow = styled.div`
  margin-top: 14px;
  padding: 10px 14px;
  border-radius: 8px;
  font-size: ${FontSize.Small};
  color: ${codeCliTheme.danger};
  background: ${codeCliTheme.dangerSoft};
  cursor: pointer;
`;

// info 查看详情文字
export const ViewDetail = styled.span`
  margin-left: 8px;
  text-decoration: underline;
  text-underline-offset: 2px;
`;

// info 应用事实提示行（broken 警示 / conflict 危险，非点击）
export const FactHintRow = styled.div<{ $danger?: boolean }>`
  margin-top: 14px;
  padding: 10px 14px;
  border-radius: 8px;
  font-size: ${FontSize.Small};
  line-height: 1.6;
  color: ${(props) => (props.$danger ? codeCliTheme.danger : codeCliTheme.warning)};
  background: ${(props) => (props.$danger ? codeCliTheme.dangerSoft : codeCliTheme.warningSoft)};
`;

// info gateway 状态文字（运行中高亮成功色）
export const GatewayStatusText = styled.span<{ $running: boolean }>`
  margin-top: 4px;
  font-size: ${FontSize.XSmall};
  color: ${(props) => (props.$running ? codeCliTheme.success : codeCliTheme.textSecondary)};
`;

// info gateway 说明行
export const GatewayHint = styled.div`
  margin-top: 14px;
  padding: 10px 14px;
  border-radius: 8px;
  font-size: ${FontSize.Small};
  color: ${codeCliTheme.textSecondary};
  background: ${codeCliTheme.bgElevated};
  line-height: 1.6;
`;

// info 屏幕阅读器专用文本（视觉隐藏，仅供读屏等辅助技术读取）
export const SrOnly = styled.span`
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
`;
