/**
 * Setup 页面样式组件
 */
import styled from 'styled-components';

/* 页面容器 */
export const PageContainer = styled.div`
  display: flex;
  height: 100vh;
  flex-direction: column;
  overflow: hidden;
  background: hsl(var(--background));
  color: hsl(var(--foreground));
`;

/* 内容区域 */
export const ContentArea = styled.div`
  flex: 1;
  overflow: auto;
`;

/* 进度指示器容器 */
export const ProgressContainer = styled.div`
  display: flex;
  justify-content: center;
  padding-top: 2rem;
`;

/* 进度步骤行 */
export const ProgressStepsRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
`;

/* 步骤圆圈 */
export const StepCircle = styled.div<{ $isCompleted: boolean; $isActive: boolean }>`
  display: flex;
  height: 2rem;
  width: 2rem;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  border: 2px solid;
  transition: border-color 0.2s, background 0.2s, color 0.2s;

  border-color: ${props => {
    if (props.$isCompleted || props.$isActive) return 'hsl(var(--primary))';
    return 'hsl(var(--muted-foreground))';
  }};

  background: ${props => {
    if (props.$isCompleted) return 'hsl(var(--primary))';
    return 'transparent';
  }};

  color: ${props => {
    if (props.$isCompleted) return 'hsl(var(--primary-foreground))';
    if (props.$isActive) return 'hsl(var(--primary))';
    return 'hsl(var(--muted-foreground))';
  }};
`;

/* 步骤连接线 */
export const StepConnector = styled.div<{ $isCompleted: boolean }>`
  height: 0.125rem;
  width: 2rem;
  transition: background 0.2s;

  background: ${props => props.$isCompleted ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'};
`;

/* 步骤内容容器 */
export const StepContentContainer = styled.div`
  margin: 0 auto;
  max-width: 42rem;
  padding: 2rem;
`;

/* 步骤标题区 */
export const StepHeader = styled.div`
  text-align: center;
  margin-bottom: 2rem;
`;

/* 步骤标题 */
export const StepTitle = styled.h1`
  font-size: 1.875rem;
  font-weight: 700;
  margin-bottom: 0.5rem;
  color: hsl(var(--foreground));
`;

/* 步骤描述 */
export const StepDescription = styled.p`
  color: hsl(var(--muted-foreground));
`;

/* 步骤内容卡片 */
export const StepCard = styled.div`
  border-radius: 0.75rem;
  background: hsl(var(--card));
  color: hsl(var(--card-foreground));
  border: 1px solid hsl(var(--border));
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
  padding: 2rem;
  margin-bottom: 2rem;
`;

/* 导航按钮行 */
export const NavigationRow = styled.div`
  display: flex;
  justify-content: space-between;
`;

/* 按钮组 */
export const ButtonGroup = styled.div`
  display: flex;
  gap: 0.5rem;
`;

/* 欢迎内容容器 */
export const WelcomeContainer = styled.div`
  text-align: center;

  > * + * {
    margin-top: 1rem;
  }
`;

/* Logo 容器 */
export const LogoContainer = styled.div`
  margin-bottom: 1rem;
  display: flex;
  justify-content: center;
`;

/* Logo 图片 */
export const LogoImage = styled.img`
  height: 4rem;
  width: 4rem;
`;

/* 欢迎标题 */
export const WelcomeTitle = styled.h2`
  font-size: 1.25rem;
  font-weight: 600;
  color: hsl(var(--foreground));
`;

/* 欢迎描述 */
export const WelcomeDescription = styled.p`
  color: hsl(var(--muted-foreground));
`;

/* 特性列表 */
export const FeatureList = styled.ul`
  text-align: left;

  > * + * {
    margin-top: 0.5rem;
  }
`;

/* 特性项 */
export const FeatureItem = styled.li`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: hsl(var(--muted-foreground));
`;

/* 运行环境检查容器 */
export const RuntimeContainer = styled.div`

  > * + * {
    margin-top: 1rem;
  }
`;

/* 检查头部行 */
export const CheckHeaderRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1rem;
`;

/* 检查标题 */
export const CheckTitle = styled.h2`
  font-size: 1.25rem;
  font-weight: 600;
  color: hsl(var(--foreground));
`;

/* 检查按钮组 */
export const CheckButtonGroup = styled.div`
  display: flex;
  gap: 0.5rem;
`;

/* 检查项列表 */
export const CheckItemList = styled.div`

  > * + * {
    margin-top: 0.75rem;
  }
`;

/* 检查项 */
export const CheckItem = styled.div`
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 1rem;
  padding: 0.75rem;
  border-radius: 0.5rem;
  background: hsl(var(--muted) / 0.5);
`;

/* 检查项左侧 */
export const CheckItemLeft = styled.div`
  text-align: left;
  min-width: 0;
`;

/* 检查项名称 */
export const CheckItemName = styled.span`
  color: hsl(var(--foreground));
`;

/* 检查项路径 */
export const CheckItemPath = styled.p`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  margin-top: 0.125rem;
  font-family: monospace;
  word-break: break-all;
`;

/* 检查项右侧 */
export const CheckItemRight = styled.div`
  display: flex;
  justify-content: flex-end;
`;

/* 状态文本 */
export const StatusText = styled.span<{ $variant: 'checking' | 'success' | 'error' }>`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  white-space: nowrap;

  color: ${props => {
    switch (props.$variant) {
      case 'checking':
        return 'hsl(var(--warning))';
      case 'success':
        return 'hsl(var(--success))';
      case 'error':
        return 'hsl(var(--destructive))';
    }
  }};
`;

/* 错误提示容器 */
export const ErrorAlert = styled.div`
  margin-top: 1rem;
  padding: 1rem;
  border-radius: 0.5rem;
  background: hsl(var(--destructive) / 0.1);
  border: 1px solid hsl(var(--destructive) / 0.2);
`;

/* 错误提示内容 */
export const ErrorAlertContent = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
`;

/* 错误提示图标 */
export const ErrorAlertIcon = styled.span`
  color: hsl(var(--destructive));
  margin-top: 0.125rem;
`;

/* 错误提示文本区 */
export const ErrorAlertText = styled.div``;

/* 错误提示标题 */
export const ErrorAlertTitle = styled.p`
  font-weight: 500;
  color: hsl(var(--destructive));
`;

/* 错误提示描述 */
export const ErrorAlertDescription = styled.p`
  font-size: 0.875rem;
  color: hsl(var(--muted-foreground));
  margin-top: 0.25rem;
`;

/* 日志查看器容器 */
export const LogViewerContainer = styled.div`
  margin-top: 1rem;
  padding: 1rem;
  border-radius: 0.5rem;
  background: hsl(var(--foreground) / 0.05);
  border: 1px solid hsl(var(--border));
`;

/* 日志查看器头部 */
export const LogViewerHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.5rem;
`;

/* 日志查看器标题 */
export const LogViewerTitle = styled.p`
  font-weight: 500;
  color: hsl(var(--foreground));
  font-size: 0.875rem;
`;

/* 日志内容 */
export const LogContent = styled.pre`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  background: hsl(var(--foreground) / 0.05);
  padding: 0.75rem;
  border-radius: 0.25rem;
  max-height: 15rem;
  overflow: auto;
  white-space: pre-wrap;
  font-family: monospace;
`;

/* 提供商选择器容器 */
export const ProviderSelectorContainer = styled.div`

  > * + * {
    margin-top: 0.5rem;
  }
`;

/* 提供商选择器头部 */
export const ProviderSelectorHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
`;

/* 提供商下拉按钮 */
export const ProviderDropdownButton = styled.button`
  width: 100%;
  border-radius: 0.375rem;
  border: 1px solid hsl(var(--input));
  background: hsl(var(--background));
  padding: 0.5rem 0.75rem;
  font-size: 0.875rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;

  &:focus {
    outline: none;
    ring: 2px solid hsl(var(--ring));
  }
`;

/* 提供商下拉内容 */
export const ProviderDropdownContent = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
`;

/* 提供商下拉菜单 */
export const ProviderDropdownMenu = styled.div`
  position: absolute;
  z-index: 20;
  margin-top: 0.25rem;
  width: 100%;
  border-radius: 0.375rem;
  border: 1px solid hsl(var(--border));
  background: hsl(var(--popover));
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
  max-height: 16rem;
  overflow: auto;
`;

/* 提供商菜单项 */
export const ProviderMenuItem = styled.button<{ $isSelected: boolean }>`
  width: 100%;
  padding: 0.5rem 0.75rem;
  text-align: left;
  font-size: 0.875rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  transition: background 0.2s;

  background: ${props => props.$isSelected ? 'hsl(var(--accent) / 0.6)' : 'transparent'};

  &:hover {
    background: hsl(var(--accent));
  }
`;

/* 提供商配置区域 */
export const ProviderConfigArea = styled.div`

  > * + * {
    margin-top: 1rem;
  }
`;

/* 配置字段容器 */
export const ConfigFieldContainer = styled.div`

  > * + * {
    margin-top: 0.5rem;
  }
`;

/* 模式切换按钮组 */
export const ModeToggleGroup = styled.div`
  display: flex;
  gap: 0.5rem;
  font-size: 0.875rem;
`;

/* 模式切换按钮 */
export const ModeToggleButton = styled.button<{ $isActive: boolean }>`
  flex: 1;
  padding: 0.5rem 0.75rem;
  border-radius: 0.5rem;
  border: 1px solid;
  transition: border-color 0.2s, background 0.2s, color 0.2s;

  border-color: ${props => props.$isActive ? 'hsl(var(--primary) / 0.3)' : 'hsl(var(--border))'};
  background: ${props => props.$isActive ? 'hsl(var(--primary) / 0.1)' : 'hsl(var(--muted) / 0.4)'};
  font-weight: ${props => props.$isActive ? '500' : '400'};
  color: ${props => props.$isActive ? 'hsl(var(--foreground))' : 'hsl(var(--muted-foreground))'};

  &:hover {
    background: ${props => props.$isActive ? 'hsl(var(--primary) / 0.1)' : 'hsl(var(--muted))'};
  }
`;

/* API 密钥输入容器 */
export const ApiKeyInputContainer = styled.div`
  position: relative;
`;

/* 显示/隐藏密码按钮 */
export const PasswordToggleBtn = styled.button`
  position: absolute;
  right: 0.75rem;
  top: 50%;
  transform: translateY(-50%);
  color: hsl(var(--muted-foreground));

  &:hover {
    color: hsl(var(--foreground));
  }
`;

/* OAuth 提示容器 */
export const OAuthPromptContainer = styled.div`
  border-radius: 0.5rem;
  background: hsl(var(--primary) / 0.1);
  border: 1px solid hsl(var(--primary) / 0.2);
  padding: 1rem;
  text-align: center;
`;

/* OAuth 提示文本 */
export const OAuthPromptText = styled.p`
  font-size: 0.875rem;
  color: hsl(var(--primary));
  margin-bottom: 0.75rem;
  display: block;
`;

/* OAuth 活动状态容器 */
export const OAuthActiveContainer = styled.div`
  margin-top: 1rem;
  padding: 1rem;
  border: 1px solid hsl(var(--border));
  border-radius: 0.75rem;
  background: hsl(var(--card));
  position: relative;
  overflow: hidden;
`;

/* OAuth 背景动画 */
export const OAuthBackgroundPulse = styled.div`
  position: absolute;
  inset: 0;
  background: hsl(var(--primary) / 0.05);
  animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;

  @keyframes pulse {
    0%, 100% {
      opacity: 1;
    }
    50% {
      opacity: 0.5;
    }
  }
`;

/* OAuth 内容区 */
export const OAuthContentArea = styled.div`
  position: relative;
  z-index: 10;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;

  > * + * {
    margin-top: 1rem;
  }
`;

/* OAuth 授权码显示区 */
export const OAuthCodeDisplay = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.75rem;
  background: hsl(var(--background));
  border: 1px solid hsl(var(--border));
  border-radius: 0.5rem;
`;

/* OAuth 授权码 */
export const OAuthCode = styled.code`
  font-size: 1.5rem;
  font-family: monospace;
  letter-spacing: 0.15em;
  font-weight: 700;
  color: hsl(var(--primary));
`;

/* 安装进度容器 */
export const InstallProgressContainer = styled.div`

  > * + * {
    margin-top: 1.5rem;
  }
`;

/* 安装头部 */
export const InstallHeader = styled.div`
  text-align: center;
`;

/* 安装图标 */
export const InstallIcon = styled.div`
  font-size: 2.5rem;
  margin-bottom: 1rem;
`;

/* 安装标题 */
export const InstallTitle = styled.h2`
  font-size: 1.25rem;
  font-weight: 600;
  margin-bottom: 0.5rem;
  color: hsl(var(--foreground));
`;

/* 安装描述 */
export const InstallDescription = styled.p`
  color: hsl(var(--muted-foreground));
`;

/* 进度条容器 */
export const ProgressBarContainer = styled.div`

  > * + * {
    margin-top: 0.5rem;
  }
`;

/* 进度条标签行 */
export const ProgressBarLabelRow = styled.div`
  display: flex;
  justify-content: space-between;
  font-size: 0.875rem;
`;

/* 进度条标签 */
export const ProgressBarLabel = styled.span`
  color: hsl(var(--muted-foreground));
`;

/* 进度条值 */
export const ProgressBarValue = styled.span`
  color: hsl(var(--primary));
`;

/* 进度条轨道 */
export const ProgressBarTrack = styled.div`
  height: 0.5rem;
  background: hsl(var(--secondary));
  border-radius: 9999px;
  overflow: hidden;
`;

/* 进度条填充 */
export const ProgressBarFill = styled.div<{ $progress: number }>`
  height: 100%;
  background: hsl(var(--primary));
  width: ${props => props.$progress}%;
  transition: width 0.3s;
`;

/* 技能安装列表 */
export const SkillInstallList = styled.div`
  max-height: 12rem;
  overflow-y: auto;

  > * + * {
    margin-top: 0.5rem;
  }
`;

/* 技能安装项 */
export const SkillInstallItem = styled.div<{ $isInstalling: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem;
  border-radius: 0.5rem;

  background: ${props => props.$isInstalling ? 'hsl(var(--muted))' : 'hsl(var(--muted) / 0.5)'};
`;

/* 技能安装项左侧 */
export const SkillInstallItemLeft = styled.div`
  display: flex;
  align-items: center;
  gap: 0.75rem;
`;

/* 技能安装项信息 */
export const SkillInstallItemInfo = styled.div``;

/* 技能名称 */
export const SkillName = styled.p`
  font-weight: 500;
  color: hsl(var(--foreground));
`;

/* 技能描述 */
export const SkillDescription = styled.p`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
`;

/* 完成内容容器 */
export const CompleteContainer = styled.div`
  text-align: center;

  > * + * {
    margin-top: 1.5rem;
  }
`;

/* 完成图标 */
export const CompleteIcon = styled.div`
  font-size: 3rem;
  margin-bottom: 1rem;
`;

/* 完成标题 */
export const CompleteTitle = styled.h2`
  font-size: 1.25rem;
  font-weight: 600;
  color: hsl(var(--foreground));
`;

/* 完成描述 */
export const CompleteDescription = styled.p`
  color: hsl(var(--muted-foreground));
`;

/* 完成摘要列表 */
export const CompleteSummaryList = styled.div`
  text-align: left;
  max-width: 28rem;
  margin: 0 auto;

  > * + * {
    margin-top: 0.75rem;
  }
`;

/* 完成摘要项 */
export const CompleteSummaryItem = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem;
  border-radius: 0.5rem;
  background: hsl(var(--muted) / 0.5);
`;

/* 摘要标签 */
export const SummaryLabel = styled.span`
  color: hsl(var(--foreground));
`;

/* 摘要值 */
export const SummaryValue = styled.span<{ $variant?: 'success' | 'warning' }>`
  color: ${props => {
    switch (props.$variant) {
      case 'success':
        return 'hsl(var(--success))';
      case 'warning':
        return 'hsl(var(--warning))';
      default:
        return 'hsl(var(--success))';
    }
  }};
`;
