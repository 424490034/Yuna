/**
 * 渠道管理页面样式
 * 使用 styled-components 编写
 */
import styled, { css } from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/* 主容器 - 左右布局 */
export const ChannelsLayout = styled.div`
  display: flex;
  height: 100%;
  overflow: hidden;
`;

/* 左侧菜单区域 */
export const Sidebar = styled.div`
  width: 240px;
  flex-shrink: 0;
  border-right: 1px solid ${Color.BorderColor};
  overflow-y: auto;
  padding: 16px 0;
  background: ${Color.WhiteBg};
`;

/* 侧边栏标题 */
export const SidebarTitle = styled.div`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextDesc};
  padding: 0 16px 12px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
`;

/* 渠道菜单项 */
export const ChannelMenuItem = styled.div<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  cursor: pointer;
  transition: background 0.2s ease;
  margin: 2px 8px;
  border-radius: 8px;

  ${({ $active }) => $active && css`
    background: ${Color.PrimaryLight};
    color: ${Color.Primary};
  `}

  &:hover {
    background: ${({ $active }) => $active ? Color.PrimaryLight : Color.Background};
  }
`;

/* 渠道菜单图标 */
export const MenuIcon = styled.span`
  font-size: 20px;
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: ${Color.PrimaryLight};
  flex-shrink: 0;
`;

/* 渠道菜单名称 */
export const MenuName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 渠道菜单状态点 */
export const MenuStatusDot = styled.span<{ $color: string }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${({ $color }) => $color};
  flex-shrink: 0;
`;

/* 右侧内容区域 */
export const ContentArea = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 24px;
  background: ${Color.LayoutContentBackground};
`;

/* 页面头部 */
export const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24px;
`;

/* 标题 */
export const HeaderTitle = styled.h2`
  font-size: ${FontSize.XXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextPrimary};
  margin: 0;
`;

/* 操作按钮区域 */
export const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* 渠道信息卡片 */
export const ChannelInfoCard = styled.div`
  border: 1px solid ${Color.BorderColor};
  border-radius: 12px;
  padding: 20px;
  background: ${Color.WhiteBg};
  margin-bottom: 20px;
`;

/* 渠道信息头部 */
export const ChannelInfoHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
`;

/* 渠道大图标 */
export const ChannelBigIcon = styled.div`
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background: ${Color.PrimaryLight};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  flex-shrink: 0;
`;

/* 渠道名称 */
export const ChannelDisplayName = styled.span`
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextPrimary};
`;

/* 渠道类型标识 */
export const ChannelTypeLabel = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  margin-left: 8px;
`;

/* 渠道描述 */
export const ChannelDescription = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  margin: 0 0 16px 0;
  line-height: 1.5;
`;

/* 状态指示 */
export const StatusIndicator = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
`;

/* 状态点 */
export const StatusDot = styled.span<{ $color: string }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${({ $color }) => $color};
  flex-shrink: 0;
`;

/* 账号列表 */
export const AccountList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/* 账号卡片 */
export const AccountCard = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-radius: 8px;
  background: ${Color.Background};
  border: 1px solid ${Color.BorderColorTwo};
  transition: border-color 0.2s ease;

  &:hover {
    border-color: ${Color.BorderColor};
  }
`;

/* 账号信息 */
export const AccountInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1;
`;

/* 账号名称 */
export const AccountName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
`;

/* 账号状态 */
export const AccountStatus = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
`;

/* 账号错误信息 */
export const AccountError = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.Error};
  margin-left: 8px;
`;

/* 账号操作按钮组 */
export const AccountActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
`;

/* 绑定标签 */
export const BindLabel = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  white-space: nowrap;
`;

/* 空状态 */
export const EmptyState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 0;
  color: ${Color.TextDesc};
  font-size: ${FontSize.Medium};
`;

/* 加载容器 */
export const LoadingContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
`;

/* 错误提示条 */
export const ErrorBanner = styled.div`
  margin-bottom: 16px;
`;

/* 配置表单容器 */
export const FormContainer = styled.div`
  width: 100%;
  max-width: 480px;
`;

/* 帮助文本 */
export const HelpText = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  margin: 4px 0 0 0;
  line-height: 1.4;
`;

/* 无账号提示 */
export const NoAccounts = styled.div`
  text-align: center;
  padding: 40px 0;
  color: ${Color.TextDesc};
  font-size: ${FontSize.Medium};
`;

/* 分区标题 */
export const SectionTitle = styled.h3`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
  margin: 0 0 16px 0;
`;