/**
 * Channels 页面样式
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css } from 'styled-components';
import { pulse, gradientShift } from '../../styles/animations';

/* 页面容器 */
export const PageContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin: -1.5rem;
  height: 100%;
  min-height: 600px;
  overflow: hidden;
  background: hsl(var(--background));
`;

/* 内容包装器 */
export const ContentWrapper = styled.div`
  position: relative;
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 2.5rem;
  padding-top: 4rem;
  z-index: 1;
`;

/* 头部区域 */
export const HeaderSection = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin-bottom: 3rem;
  flex-shrink: 0;
  gap: 1rem;

  @media (min-width: 768px) {
    flex-direction: row;
    align-items: flex-start;
    justify-content: space-between;
  }
`;

/* 标题区域 */
export const TitleSection = styled.div``;

/* 页面标题 */
export const PageTitle = styled.h1`
  position: relative;
  font-size: 3rem;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
  color: hsl(var(--foreground));
  margin-bottom: 0.75rem;
  font-weight: 400;
  letter-spacing: -0.025em;
  background: var(--gradient-primary);
  background-clip: text;
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-size: 200% 200%;
  animation: ${gradientShift} 4s ease infinite;

  @media (min-width: 768px) {
    font-size: 3.75rem;
  }
`;

/* 页面描述 */
export const PageDescription = styled.p`
  position: relative;
  font-size: 17px;
  color: hsl(var(--muted-foreground));
  font-weight: 500;
  margin: 0;
`;

/* 操作按钮区域 */
export const ActionButtonsContainer = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.75rem;

  @media (min-width: 768px) {
    margin-top: 0.5rem;
  }
`;

/* 刷新按钮 */
export const RefreshButton = styled.button<{ $disabled?: boolean }>`
  position: relative;
  height: 2.25rem;
  font-size: 13px;
  font-weight: 500;
  border-radius: 9999px;
  padding: 0 1rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--card));
  color: hsl(var(--foreground));
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  overflow: hidden;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-smooth);

  /* 悬停光效 */
  &::before {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--gradient-primary);
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
  }

  ${({ $disabled }) =>
    $disabled &&
    css`
      opacity: 0.5;
      cursor: not-allowed;
    `}

  &:hover:not(:disabled) {
    border-color: hsl(var(--primary) / 0.3);
    box-shadow: var(--shadow-primary);
    transform: translateY(-2px);

    &::before {
      opacity: 0.08;
    }
  }

  &:active:not(:disabled) {
    transform: scale(0.98);
  }
`;

/* 列表容器 */
export const ListContainer = styled.div`
  flex: 1;
  overflow-y: auto;
  padding-right: 0.5rem;
  padding-bottom: 2.5rem;
  min-height: 0;
  margin-right: -0.5rem;
`;

/* 警告提示栏 */
export const WarningBanner = styled.div`
  position: relative;
  margin-bottom: 2rem;
  padding: 1rem;
  border-radius: 0.75rem;
  border: 2px solid hsl(var(--warning));
  background: hsl(var(--warning) / 0.25);
  display: flex;
  align-items: center;
  gap: 0.75rem;
  box-shadow: 0 0 25px hsl(var(--warning) / 0.4);
  overflow: hidden;

  /* 左边框光效 */
  &::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 4px;
    background: hsl(var(--warning));
    box-shadow: 0 0 15px hsl(var(--warning));
  }
`;

/* 警告文本 */
export const WarningText = styled.span`
  color: hsl(var(--warning));
  font-size: 0.875rem;
  font-weight: 500;
`;

/* 网关健康警示栏 */
export const HealthBanner = styled.div`
  position: relative;
  margin-bottom: 1.5rem;
  padding: 1rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--destructive) / 0.4);
  background: linear-gradient(
    135deg,
    hsl(var(--destructive) / 0.1) 0%,
    hsl(var(--destructive) / 0.05) 100%
  );
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
`;

/* 健康警示标题行 */
export const HealthTitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.75rem;
`;

/* 健康警示标题文本 */
export const HealthTitleText = styled.span`
  color: hsl(var(--destructive));
  font-size: 0.875rem;
  font-weight: 600;
  flex: 1;
`;

/* 健康警示原因 */
export const HealthReasonText = styled.p`
  margin: 0;
  color: hsl(var(--muted-foreground));
  font-size: 0.8125rem;
  line-height: 1.5;
`;

/* 健康操作行 */
export const HealthActionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
`;

/* 健康操作按钮 */
export const HealthButton = styled.button<{ $variant?: 'primary' | 'ghost' }>`
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  height: 30px;
  padding: 0 0.875rem;
  border-radius: 0.5rem;
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  border: 1px solid hsl(var(--border));
  background: ${(props) =>
    props.$variant === 'primary'
      ? 'hsl(var(--primary))'
      : 'transparent'};
  color: ${(props) =>
    props.$variant === 'primary'
      ? 'hsl(var(--primary-foreground))'
      : 'hsl(var(--foreground))'};
  transition: opacity 0.2s;

  &:hover {
    opacity: 0.85;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/* 诊断信息展示区 */
export const DiagnosticsPre = styled.pre`
  margin-top: 0.75rem;
  padding: 0.75rem;
  border-radius: 0.5rem;
  border: 1px solid hsl(var(--border));
  background: hsl(var(--card));
  font-size: 0.75rem;
  font-family: monospace;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 240px;
  overflow: auto;
  color: hsl(var(--muted-foreground));
`;

/* 错误提示栏 */
export const ErrorBanner = styled.div`
  position: relative;
  margin-bottom: 2rem;
  padding: 1rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--destructive) / 0.4);
  background: linear-gradient(
    135deg,
    hsl(var(--destructive) / 0.1) 0%,
    hsl(var(--destructive) / 0.05) 100%
  );
  display: flex;
  align-items: center;
  gap: 0.75rem;
  box-shadow: 0 0 20px hsl(var(--destructive) / 0.15);
  overflow: hidden;

  /* 左边框光效 */
  &::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 3px;
    background: hsl(var(--destructive));
    box-shadow: 0 0 10px hsl(var(--destructive));
  }
`;

/* 错误文本 */
export const ErrorText = styled.span`
  color: hsl(var(--destructive));
  font-size: 0.875rem;
  font-weight: 500;
`;

/* 区块标题 */
export const SectionTitle = styled.h2`
  font-size: 1.875rem;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
  color: hsl(var(--foreground));
  margin-bottom: 1.5rem;
  font-weight: 400;
  letter-spacing: -0.025em;
`;

/* 已配置区块 */
export const ConfiguredSection = styled.div`
  margin-bottom: 3rem;
`;

/* 渠道卡片 */
export const ChannelCard = styled.div`
  position: relative;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.3);
  padding: 1rem;
  background: hsl(var(--card));
  overflow: hidden;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-smooth);

  /* 右上角色块光晕 */
  &::before {
    content: '';
    position: absolute;
    top: -20%;
    right: -10%;
    width: 60%;
    height: 80%;
    background: radial-gradient(
      ellipse at center,
      hsl(var(--primary) / 0.08) 0%,
      transparent 70%
    );
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
    border-radius: inherit;
  }

  &:hover {
    transform: translateY(-3px);
    box-shadow: var(--shadow-hover);
    border-color: hsl(var(--primary) / 0.2);

    &::before {
      opacity: 1;
    }

    /* 图标光效 */
    & > div:first-child > div:first-child {
      box-shadow: var(--shadow-primary);

      &::after {
        opacity: 0.5;
        transform: scale(1.1);
      }
    }
  }
`;

/* 渠道头部行 */
export const ChannelHeaderRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
`;

/* 渠道信息容器 */
export const ChannelInfoContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 0;
`;

/* 渠道图标容器 */
export const ChannelIconContainer = styled.div`
  position: relative;
  height: 40px;
  width: 40px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: hsl(var(--foreground));
  background: var(--gradient-primary);
  border: none;
  border-radius: 9999px;
  box-shadow: var(--shadow-primary);
  transition:
    transform var(--duration-normal) var(--ease-elastic),
    box-shadow var(--duration-normal) var(--ease-smooth);

  /* 图标光晕 */
  &::after {
    content: '';
    position: absolute;
    inset: -4px;
    border-radius: inherit;
    background: inherit;
    filter: blur(8px);
    opacity: 0.35;
    z-index: -1;
    transition:
      opacity var(--duration-normal) var(--ease-smooth),
      transform var(--duration-normal) var(--ease-elastic);
  }

  --channel-icon-filter: none;

  html.dark & {
    --channel-icon-filter: brightness(0) invert(1);
  }

  &:hover {
    transform: scale(1.1);
  }
`;

/* 渠道名称容器 */
export const ChannelNameContainer = styled.div`
  min-width: 0;
`;

/* 渠道名称 */
export const ChannelName = styled.h3`
  font-size: 16px;
  font-weight: 600;
  color: hsl(var(--foreground));
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/* 渠道类型行 - 包含类型文本、分隔符、状态点和状态文本 */
export const ChannelTypeRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 12px;
  color: hsl(var(--muted-foreground));
`;

/* 渠道类型文本 */
export const ChannelTypeText = styled.span`
  font-size: 12px;
  color: hsl(var(--muted-foreground));
`;

/* 圆点分隔符 */
export const ChannelTypeSeparator = styled.span`
  width: 0.25rem;
  height: 0.25rem;
  border-radius: 9999px;
  background: hsl(var(--foreground) / 0.2);

  html.dark & {
    background: hsl(var(--foreground) / 0.2);
  }
`;

/* 状态行 - 包含状态点和状态文本 */
export const StatusRow = styled.span`
  display: flex;
  align-items: center;
  gap: 0.25rem;
`;

/* 状态指示点 - 简洁内联样式 */
export const StatusDot = styled.span<{
  $status: 'connected' | 'connecting' | 'degraded' | 'disconnected' | 'error';
}>`
  display: inline-block;
  width: 0.375rem;
  height: 0.375rem;
  border-radius: 9999px;
  flex-shrink: 0;

  ${({ $status }) => {
    switch ($status) {
      case 'connected':
        return css`
          background-color: hsl(142 76% 36%);
        `;
      case 'connecting':
        return css`
          background-color: hsl(199 89% 48%);
          animation: ${pulse} 1s ease-in-out infinite;
        `;
      case 'degraded':
        return css`
          background-color: hsl(45 93% 47%);
        `;
      case 'error':
        return css`
          background-color: hsl(0 84% 60%);
        `;
      default:
        return css`
          background-color: hsl(var(--muted-foreground) / 0.5);
        `;
    }
  }}
`;

/* 状态文本标签 */
export const StatusLabel = styled.span`
  font-size: 12px;
  color: hsl(var(--muted-foreground));
`;

/* 操作按钮组 */
export const ActionButtons = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
`;

/* 小按钮 */
export const SmallButton = styled.button`
  position: relative;
  height: 2rem;
  font-size: 0.75rem;
  border-radius: 9999px;
  padding: 0 0.75rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--card));
  color: hsl(var(--foreground));
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  overflow: hidden;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-smooth);

  &::before {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--gradient-primary);
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
  }

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
    box-shadow: var(--shadow-primary);
    transform: translateY(-1px);

    &::before {
      opacity: 0.08;
    }
  }

  &:active {
    transform: scale(0.98);
  }
`;

/* 图标按钮 */
export const IconButton = styled.button<{ $variant?: 'default' | 'danger' }>`
  position: relative;
  height: 1.75rem;
  width: 1.75rem;
  border-radius: 0.5rem;
  border: none;
  background: transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);
  color: hsl(var(--muted-foreground));

  ${({ $variant }) =>
    $variant === 'danger'
      ? css`
          &:hover {
            background: hsl(var(--destructive) / 0.1);
            color: hsl(var(--destructive));
            box-shadow: 0 0 12px hsl(var(--destructive) / 0.2);
          }
        `
      : css`
          &:hover {
            background: hsl(var(--primary) / 0.1);
            color: hsl(var(--primary));
            box-shadow: var(--glow-primary-sm);
          }
        `}

  &:active {
    transform: scale(0.95);
  }
`;

/* 账号列表 */
export const AccountList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`;

/* 账号项 */
export const AccountItem = styled.div`
  position: relative;
  border-radius: 0.75rem;
  background: linear-gradient(
    135deg,
    hsl(var(--muted) / 0.8) 0%,
    hsl(var(--muted) / 0.4) 100%
  );
  padding: 0.5rem 0.75rem;
  border: 1px solid hsl(var(--border) / 0.2);
  transition:
    border-color var(--duration-normal) var(--ease-smooth),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover {
    border-color: hsl(var(--primary) / 0.2);
    box-shadow: var(--shadow-primary);
  }
`;

/* 账号行 */
export const AccountRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
`;

/* 账号信息 */
export const AccountInfo = styled.div`
  min-width: 0;
`;

/* 账号名称 */
export const AccountName = styled.p`
  font-size: 13px;
  font-weight: 500;
  color: hsl(var(--foreground));
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/* 账号错误 */
export const AccountError = styled.div`
  font-size: 12px;
  color: hsl(var(--destructive));
  margin-top: 0.25rem;
`;

/* 账号操作区域 */
export const AccountActions = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
`;

/* 绑定标签 */
export const BindLabel = styled.span`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
`;

/* 下拉选择框 */
export const SelectBox = styled.select`
  height: 2rem;
  border-radius: 0.5rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background-color: hsl(var(--card));
  padding: 0 0.5rem;
  font-size: 0.75rem;
  color: hsl(var(--foreground));
  cursor: pointer;
  transition:
    border-color var(--duration-normal) var(--ease-smooth),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
    box-shadow: var(--shadow-primary);
  }

  &:focus {
    outline: none;
    border-color: hsl(var(--primary) / 0.5);
    box-shadow: var(--glow-primary-sm);
  }
`;

/* 支持渠道网格 */
export const SupportedGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(1, 1fr);
  gap: 1rem 1.5rem;

  @media (min-width: 768px) {
    grid-template-columns: repeat(2, 1fr);
  }
`;

/* 支持渠道按钮 */
export const SupportedButton = styled.button`
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 1rem;
  padding: 1rem;
  border-radius: 1rem;
  text-align: left;
  border: 1px solid hsl(var(--border) / 0.3);
  overflow: hidden;
  background: hsl(var(--card));
  cursor: pointer;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-smooth);

  /* 右上角色块光晕 */
  &::before {
    content: '';
    position: absolute;
    top: -20%;
    right: -10%;
    width: 60%;
    height: 80%;
    background: radial-gradient(
      ellipse at center,
      hsl(var(--primary) / 0.08) 0%,
      transparent 70%
    );
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
    border-radius: inherit;
  }

  &:hover {
    transform: translateY(-3px);
    box-shadow: var(--shadow-hover);
    border-color: hsl(var(--primary) / 0.2);

    &::before {
      opacity: 1;
    }

    /* 图标光效 */
    & > div:first-child {
      box-shadow: var(--shadow-primary);

      &::after {
        opacity: 0.5;
        transform: scale(1.1);
      }
    }
  }

  &:active {
    transform: scale(0.99);
  }
`;

/* 支持渠道图标容器 */
export const SupportedIconContainer = styled.div`
  position: relative;
  height: 46px;
  width: 46px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: hsl(var(--foreground));
  background: var(--gradient-primary);
  border-radius: 9999px;
  box-shadow: var(--shadow-primary);
  margin-bottom: 0.75rem;
  transition:
    transform var(--duration-normal) var(--ease-elastic),
    box-shadow var(--duration-normal) var(--ease-smooth);

  /* 图标光晕 */
  &::after {
    content: '';
    position: absolute;
    inset: -4px;
    border-radius: inherit;
    background: inherit;
    filter: blur(10px);
    opacity: 0.35;
    z-index: -1;
    transition:
      opacity var(--duration-normal) var(--ease-smooth),
      transform var(--duration-normal) var(--ease-elastic);
  }

  --channel-icon-filter: none;

  html.dark & {
    --channel-icon-filter: brightness(0) invert(1);
  }

  &:hover {
    transform: scale(1.1);
  }
`;

/* 支持渠道内容 */
export const SupportedContent = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  padding-top: 0.125rem;
  margin-top: 0.25rem;
`;

/* 支持渠道标题行 */
export const SupportedHeaderRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.25rem;
`;

/* 支持渠道名称 */
export const SupportedName = styled.h3`
  font-size: 16px;
  font-weight: 600;
  color: hsl(var(--foreground));
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/* 插件徽章 */
export const PluginBadge = styled.span`
  display: inline-flex;
  font-family: ui-monospace, monospace;
  font-size: 10px;
  font-weight: 500;
  padding: 0.125rem 0.5rem;
  border-radius: 9999px;
  background: var(--gradient-primary);
  border: none;
  box-shadow: var(--shadow-primary);
  color: hsl(var(--primary-foreground));
`;

/* 支持渠道描述 */
export const SupportedDescription = styled.p`
  font-size: 13.5px;
  color: hsl(var(--muted-foreground));
  margin: 0;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
`;

/* 加载容器 */
export const LoadingContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin: -1.5rem;
  height: 100%;
  min-height: 600px;
  align-items: center;
  justify-content: center;
  background: hsl(var(--background));

  /* 加载光晕效果 */
  &::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 60%;
    height: 60%;
    background: var(--gradient-glow);
    opacity: 0.4;
    animation: load-pulse 2s ease-in-out infinite;
  }

  @keyframes load-pulse {
    0%,
    100% {
      opacity: 0.3;
      transform: translate(-50%, -50%) scale(1);
    }
    50% {
      opacity: 0.5;
      transform: translate(-50%, -50%) scale(1.1);
    }
  }
`;

/* 渠道列表 */
export const ChannelList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1rem;
`;
