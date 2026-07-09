/**
 * Channels 渠道管理页面样式
 * 使用 styled-components
 */
import styled, { css } from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/* 页面容器 */
export const PageContainer = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 24px;
  overflow: hidden;
`;

/* 页面头部 */
export const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24px;
  flex-shrink: 0;
`;

/* 标题 */
export const Title = styled.h2`
  font-size: ${FontSize.XXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextPrimary};
  margin: 0;
`;

/* 操作按钮区域 */
export const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

/* 内容区域 */
export const Content = styled.div`
  flex: 1;
  overflow-y: auto;
  min-height: 0;
`;

/* 区块标题 */
export const SectionTitle = styled.h3`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
  margin: 0 0 16px 0;
`;

/* 已配置区域 */
export const ConfiguredSection = styled.div`
  margin-bottom: 32px;
`;

/* 渠道卡片列表 */
export const ChannelList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

/* 渠道卡片 */
export const ChannelCard = styled.div`
  border: 1px solid ${Color.BorderColor};
  border-radius: 12px;
  padding: 16px;
  background: ${Color.WhiteBg};
  transition: box-shadow 0.2s ease;

  &:hover {
    box-shadow: 0 2px 12px rgba(0, 0, 0, 0.08);
  }
`;

/* 渠道头部行 */
export const ChannelHeaderRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
`;

/* 渠道信息 */
export const ChannelInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

/* 渠道图标 */
export const ChannelIcon = styled.div`
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: ${Color.PrimaryLight};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  flex-shrink: 0;
`;

/* 渠道名称 */
export const ChannelName = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
`;

/* 渠道类型 */
export const ChannelType = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  margin-left: 8px;
`;

/* 状态指示点 */
export const StatusDot = styled.span<{
  $status: 'connected' | 'connecting' | 'degraded' | 'disconnected' | 'error';
}>`
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;

  ${({ $status }) => {
    switch ($status) {
      case 'connected':
        return css`background: ${Color.Success};`;
      case 'connecting':
        return css`background: ${Color.Primary};`;
      case 'degraded':
        return css`background: ${Color.Warning};`;
      case 'error':
        return css`background: ${Color.Error};`;
      default:
        return css`background: ${Color.TextDesc};`;
    }
  }}
`;

/* 状态标签 */
export const StatusLabel = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  margin-left: 4px;
`;

/* 操作按钮组 */
export const CardActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* 账号列表 */
export const AccountList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/* 账号项 */
export const AccountItem = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: 8px;
  background: ${Color.Background};
  border: 1px solid ${Color.BorderColorTwo};
`;

/* 账号信息 */
export const AccountInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
`;

/* 账号名称 */
export const AccountName = styled.span`
  font-size: ${FontSize.Medium};
  color: ${Color.TextPrimary};
  font-weight: ${FontWeight.Medium};
`;

/* 账号错误 */
export const AccountError = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.Error};
  margin-left: 8px;
`;

/* 账号操作 */
export const AccountActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* 绑定标签 */
export const BindLabel = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
`;

/* 下拉选择框 */
export const SelectBox = styled.select`
  height: 32px;
  border-radius: 6px;
  border: 1px solid ${Color.BorderColor};
  background: ${Color.WhiteBg};
  padding: 0 8px;
  font-size: ${FontSize.Small};
  color: ${Color.TextPrimary};
  cursor: pointer;
  outline: none;

  &:focus {
    border-color: ${Color.Primary};
  }
`;

/* 支持的渠道网格 */
export const SupportedGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
`;

/* 支持渠道卡片 */
export const SupportedCard = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px;
  border-radius: 12px;
  border: 1px solid ${Color.BorderColor};
  background: ${Color.WhiteBg};
  cursor: pointer;
  transition: box-shadow 0.2s ease, border-color 0.2s ease;

  &:hover {
    box-shadow: 0 2px 12px rgba(0, 0, 0, 0.08);
    border-color: ${Color.Primary};
  }
`;

/* 支持渠道图标 */
export const SupportedIcon = styled.div`
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: ${Color.PrimaryLight};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  flex-shrink: 0;
`;

/* 支持渠道内容 */
export const SupportedContent = styled.div`
  flex: 1;
  min-width: 0;
`;

/* 支持渠道名称 */
export const SupportedName = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
  display: block;
`;

/* 支持渠道描述 */
export const SupportedDesc = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  margin-top: 4px;
  display: block;
`;

/* 加载容器 */
export const LoadingContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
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

/* Modal 内容容器：components/Modal body 强制 align-items:center，Form 需 width:100% 才能正常铺满 */
/* 固定最大高度 500px，内容超出时滚动，避免溢出窗口 */
export const ModalContentWrapper = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  max-height: 500px;
  overflow-y: auto;
`;