/**
 * Skills 页面样式组件
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css, keyframes } from 'styled-components';
import {
  gradientShift,
} from '../../styles/animations';

/* 脉冲动画 - 保留局部定义（带 translate 居中效果） */
const pulseGlow = keyframes`
  0%, 100% {
    opacity: 0.3;
    transform: translate(-50%, -50%) scale(1);
  }
  50% {
    opacity: 0.5;
    transform: translate(-50%, -50%) scale(1.1);
  }
`;

/* 页面容器 */
export const PageContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin: -1.5rem;
  background: hsl(var(--background));
  height: 100%;
  min-height: 600px;
  overflow: hidden;
`;

/* 加载容器 */
export const LoadingContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin: -1.5rem;
  background: hsl(var(--background));
  height: 100%;
  min-height: 600px;
  align-items: center;
  justify-content: center;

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
    animation: ${pulseGlow} 2s ease-in-out infinite;
  }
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
  display: flex;
  flex-direction: column;
  margin-bottom: 1.5rem;
  flex-shrink: 0;
  gap: 1rem;

  @media (min-width: 768px) {
    flex-direction: row;
    align-items: flex-start;
    justify-content: space-between;
  }
`;

/* 主标题 */
export const MainTitle = styled.h1`
  position: relative;
  font-size: 3rem;
  color: hsl(var(--foreground));
  margin-bottom: 0.75rem;
  font-weight: 400;
  letter-spacing: -0.025em;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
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

/* 副标题 */
export const SubTitle = styled.p`
  position: relative;
  font-size: 17px;
  color: hsl(var(--muted-foreground));
  font-weight: 500;
`;

/* 头部按钮区 */
export const HeaderActions = styled.div`
  display: flex;
  align-items: center;
  gap: 0.75rem;

  @media (min-width: 768px) {
    margin-top: 0.5rem;
  }
`;

/* 打开目录按钮 */
export const OpenFolderButton = styled.button`
  position: relative;
  background: transparent;
  flex-shrink: 0;
  font-size: 13px;
  font-weight: 500;
  padding: 0 1rem;
  height: 2rem;
  border-radius: 9999px;
  border: 1px solid hsl(var(--border) / 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  color: hsl(var(--foreground));
  cursor: pointer;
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
    transform: translateY(-2px);

    &::before {
      opacity: 0.08;
    }
  }

  &:active {
    transform: scale(0.98);
  }
`;

/* 网关警告 */
export const GatewayWarning = styled.div`
  position: relative;
  margin-bottom: 1.5rem;
  padding: 1rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--warning));
  background: hsl(var(--warning) / 0.2);
  display: flex;
  align-items: center;
  gap: 0.75rem;
  box-shadow: 0 0 20px hsl(var(--warning) / 0.3);
  overflow: hidden;

  /* 左边框光效 */
  &::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 3px;
    background: hsl(var(--warning));
    box-shadow: 0 0 10px hsl(var(--warning));
  }
`;

/* 警告图标 */
export const WarningIcon = styled.span`
  position: relative;
  font-size: 20px;
  color: hsl(var(--warning));
`;

/* 警告文本 */
export const WarningText = styled.span`
  position: relative;
  color: hsl(var(--warning));
  font-size: 14px;
  font-weight: 500;
`;

/* 子导航栏 */
export const SubNavigation = styled.div`
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid hsl(var(--border) / 0.3);
  padding-bottom: 1rem;
  margin-bottom: 1rem;
  flex-shrink: 0;
  gap: 1rem;

  @media (min-width: 768px) {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
`;

/* 搜索和过滤区 */
export const SearchFilterArea = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
  font-size: 14px;
`;

/* 搜索框容器 */
export const SearchBoxContainer = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  background: hsl(var(--muted) / 0.5);
  border-radius: 9999px;
  padding: 0.375rem 0.75rem;
  border: 1px solid hsl(var(--border) / 0.3);
  transition:
    border-color var(--duration-normal) var(--ease-smooth),
    box-shadow var(--duration-normal) var(--ease-out);
  margin-right: 0.5rem;

  &:focus-within {
    border-color: hsl(var(--primary) / 0.5);
    box-shadow: var(--glow-primary-sm);
  }
`;

/* 搜索输入框 */
export const SearchInput = styled.input`
  margin-left: 0.5rem;
  background: transparent;
  outline: none;
  width: 7rem;
  font-weight: 400;
  font-size: 13px;
  color: hsl(var(--foreground));

  &::placeholder {
    color: hsl(var(--muted-foreground));
  }

  @media (min-width: 768px) {
    width: 10rem;
  }
`;

/* 清除按钮 */
export const ClearButton = styled.button`
  position: relative;
  color: hsl(var(--muted-foreground));
  flex-shrink: 0;
  margin-left: 0.25rem;
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 0;
  transition: color var(--duration-fast) var(--ease-smooth);

  &:hover {
    color: hsl(var(--primary));
  }
`;

/* 过滤器标签组 */
export const FilterTabs = styled.div`
  display: flex;
  align-items: center;
  gap: 1.5rem;
`;

/* 过滤器标签按钮 */
export const FilterTab = styled.button<{ $active: boolean }>`
  position: relative;
  font-weight: 500;
  transition:
    color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);
  display: flex;
  align-items: center;
  gap: 0.375rem;
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 0;
  color: ${(props) =>
    props.$active ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'};

  &:hover {
    color: hsl(var(--foreground));
    transform: translateY(-1px);
  }

  ${({ $active }) =>
    $active &&
    css`
      &::after {
        content: '';
        position: absolute;
        bottom: -4px;
        left: 0;
        right: 0;
        height: 2px;
        background: var(--gradient-primary);
        border-radius: 1px;
        box-shadow: var(--glow-primary-sm);
      }
    `}
`;

/* 操作按钮区 */
export const ActionButtonsArea = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
`;

/* 内容滚动区域 */
export const ContentScrollArea = styled.div`
  flex: 1;
  overflow-y: auto;
  padding-right: 0.5rem;
  padding-bottom: 2.5rem;
  min-height: 0;
  margin-right: -0.5rem;
`;

/* 错误提示 */
export const ErrorAlert = styled.div`
  position: relative;
  margin-bottom: 1rem;
  padding: 1rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--destructive) / 0.4);
  background: linear-gradient(
    135deg,
    hsl(var(--destructive) / 0.1) 0%,
    hsl(var(--destructive) / 0.05) 100%
  );
  color: hsl(var(--destructive));
  font-size: 14px;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 0.5rem;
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

/* 技能列表 */
export const SkillList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
`;

/* 空状态容器 */
export const EmptyStateContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 5rem 0;
  color: hsl(var(--muted-foreground));
`;

/* 空状态图标 */
export const EmptyIcon = styled.span`
  position: relative;
  font-size: 40px;
  margin-bottom: 1rem;
  opacity: 0.5;
`;

/* 技能卡片 */
export const SkillCard = styled.div`
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding: 0.875rem 0.75rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--card));
  cursor: pointer;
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
      hsl(var(--primary) / 0.06) 0%,
      transparent 70%
    );
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
    border-radius: inherit;
  }

  &:last-child {
    border-bottom: none;
  }

  &:hover {
    transform: translateY(-2px);
    box-shadow: var(--shadow-hover);
    border-color: hsl(var(--primary) / 0.2);
    background: linear-gradient(
      135deg,
      hsl(var(--card)) 0%,
      hsl(var(--primary-soft)) 100%
    );

    &::before {
      opacity: 1;
    }

    /* 图标光效 */
    & > div > div:first-child {
      box-shadow: var(--shadow-primary);

      &::after {
        opacity: 0.5;
        transform: scale(1.1);
      }
    }
  }
`;

/* 技能内容区 */
export const SkillContent = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 1rem;
  flex: 1;
  overflow: hidden;
  padding-right: 1rem;
`;

/* 技能图标容器 */
export const SkillIconContainer = styled.div`
  position: relative;
  height: 2.5rem;
  width: 2.5rem;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.5rem;
  background: var(--gradient-primary);
  border: none;
  border-radius: 0.75rem;
  overflow: hidden;
  box-shadow: var(--shadow-primary);
  transition:
    transform var(--duration-normal) var(--ease-elastic),
    box-shadow var(--duration-normal) var(--ease-smooth);

  /* 图标光晕 */
  &::after {
    content: '';
    position: absolute;
    inset: -3px;
    border-radius: inherit;
    background: inherit;
    filter: blur(6px);
    opacity: 0.3;
    z-index: -1;
    transition:
      opacity var(--duration-normal) var(--ease-smooth),
      transform var(--duration-normal) var(--ease-elastic);
  }
`;

/* 技能信息区 */
export const SkillInfo = styled.div`
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;

/* 技能标题行 */
export const SkillTitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.25rem;
`;

/* 技能名称 */
export const SkillName = styled.h3`
  font-size: 15px;
  font-weight: 600;
  color: hsl(var(--foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 技能描述 */
export const SkillDescription = styled.p`
  font-size: 13.5px;
  color: hsl(var(--muted-foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding-right: 1.5rem;
  line-height: 1.5;
`;

/* 技能元信息行 */
export const SkillMetaRow = styled.div`
  margin-top: 0.25rem;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 11px;
  color: hsl(var(--muted-foreground));
`;

/* 技能路径 */
export const SkillPath = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: monospace;
`;

/* 技能操作区 */
export const SkillActions = styled.div`
  display: flex;
  align-items: center;
  gap: 1.5rem;
  flex-shrink: 0;
`;

/* 版本号 */
export const VersionText = styled.span`
  position: relative;
  font-size: 13px;
  font-family: monospace;
  color: hsl(var(--muted-foreground));
`;

/* Sheet 内容容器 */
export const SheetContentContainer = styled.div`
  position: relative;
  width: 100%;
  max-width: 28rem;
  padding: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--glass-bg));
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  box-shadow: var(--glass-shadow);

  @media (min-width: 640px) {
    max-width: 35rem;
  }
`;

/* 安装 Sheet 容器 */
export const InstallSheetContainer = styled.div`
  position: relative;
  width: 100%;
  max-width: 35rem;
  padding: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--glass-bg));
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  box-shadow: var(--glass-shadow);
`;

/* Sheet 滚动内容 */
export const SheetScrollContent = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 2rem 2rem 2.5rem;
`;

/* Sheet 头部 */
export const SheetHeader = styled.div`
  position: relative;
  padding: 1.75rem 1.75rem;
  border-bottom: 1px solid hsl(var(--border) / 0.3);
`;

/* Sheet 标题 */
export const SheetTitle = styled.h2`
  position: relative;
  font-size: 24px;
  color: hsl(var(--foreground));
  font-weight: 400;
  letter-spacing: -0.025em;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
`;

/* Sheet 副标题 */
export const SheetSubTitle = styled.p`
  position: relative;
  margin-top: 0.25rem;
  font-size: 13px;
  color: hsl(var(--muted-foreground));
`;

/* 详情技能图标容器 */
export const DetailIconContainer = styled.div`
  position: relative;
  width: 4rem;
  height: 4rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background: var(--gradient-primary);
  flex-shrink: 0;
  margin-bottom: 1rem;
  box-shadow: var(--shadow-primary);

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
  }
`;

/* 详情技能图标 */
export const DetailIcon = styled.span`
  font-size: 2rem;
`;

/* 核心标记容器 */
export const CoreBadgeContainer = styled.div`
  position: absolute;
  bottom: -0.25rem;
  right: -0.25rem;
  background: hsl(var(--card));
  border-radius: 9999px;
  padding: 0.25rem;
  box-shadow: var(--shadow-primary);
  border: 1px solid hsl(var(--primary) / 0.2);
`;

/* 详情标题 */
export const DetailTitle = styled.h2`
  position: relative;
  font-size: 28px;
  color: hsl(var(--foreground));
  font-weight: 400;
  margin-bottom: 0.75rem;
  text-align: center;
  letter-spacing: -0.025em;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
  background: var(--gradient-primary);
  background-clip: text;
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-size: 200% 200%;
  animation: ${gradientShift} 4s ease infinite;
`;

/* 详情徽章行 */
export const DetailBadgeRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.625rem;
  margin-bottom: 1.5rem;
  opacity: 0.8;
`;

/* 详情描述 */
export const DetailDescription = styled.p`
  position: relative;
  font-size: 14px;
  color: hsl(var(--muted-foreground));
  font-weight: 500;
  line-height: 1.6;
  text-align: center;
  padding: 0 1rem;
`;

/* 详情内容区 */
export const DetailContent = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 2rem;
`;

/* 详情区块 */
export const DetailSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0 0.25rem;
  margin-bottom: 1.75rem;
`;

/* 区块标题 */
export const SectionTitle = styled.h3`
  position: relative;
  font-size: 13px;
  font-weight: 700;
  color: hsl(var(--foreground));
`;

/* 区块标题行 */
export const SectionTitleRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
`;

/* 路径输入行 */
export const PathInputRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
`;

/* API 密钥标题 */
export const ApiKeyTitle = styled.h3`
  position: relative;
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: hsl(var(--foreground));
`;

/* API 密钥提示 */
export const ApiKeyHint = styled.p`
  position: relative;
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  margin-top: 0.5rem;
  font-weight: 500;
`;

/* 环境变量标题 */
export const EnvTitle = styled.h3`
  position: relative;
  font-size: 13px;
  font-weight: 700;
  color: hsl(var(--foreground));
`;

/* 环境变量列表 */
export const EnvList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`;

/* 环境变量空状态 */
export const EnvEmptyState = styled.div`
  position: relative;
  font-size: 13px;
  color: hsl(var(--muted-foreground));
  font-weight: 500;
  font-style: italic;
  display: flex;
  align-items: center;
  background: hsl(var(--muted) / 0.5);
  border: 1px solid hsl(var(--border) / 0.3);
  border-radius: 0.75rem;
  padding: 0.75rem 1rem;
`;

/* 环境变量行 */
export const EnvRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.75rem;
`;

/* 外部链接区 */
export const ExternalLinksArea = styled.div`
  display: flex;
  gap: 0.5rem;
  justify-content: center;
  padding-top: 2rem;
`;

/* 详情底部按钮区 */
export const DetailFooter = styled.div`
  padding-top: 2rem;
  padding-bottom: 1rem;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  width: 100%;
  padding-left: 0.5rem;
  padding-right: 0.5rem;
  max-width: 340px;
  margin: 0 auto;
`;

/* 安装搜索区 */
export const InstallSearchArea = styled.div`
  margin-top: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;

  @media (min-width: 768px) {
    flex-direction: row;
  }
`;

/* 安装搜索框容器 */
export const InstallSearchBox = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  background: hsl(var(--muted) / 0.5);
  border-radius: 0.75rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid hsl(var(--border) / 0.3);
  flex: 1;
  transition:
    border-color var(--duration-normal) var(--ease-smooth),
    box-shadow var(--duration-normal) var(--ease-out);

  &:focus-within {
    border-color: hsl(var(--primary) / 0.5);
    box-shadow: var(--glow-primary-sm);
  }
`;

/* 安装内容区 */
export const InstallContentArea = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 1rem 1.5rem;
`;

/* 搜索结果列表 */
export const SearchResultList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
`;

/* 搜索结果卡片 */
export const SearchResultCard = styled.div`
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding: 0.875rem 0.75rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--card));
  cursor: pointer;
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
      hsl(var(--primary) / 0.06) 0%,
      transparent 70%
    );
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
    border-radius: inherit;
  }

  &:last-child {
    border-bottom: none;
  }

  &:hover {
    transform: translateY(-2px);
    box-shadow: var(--shadow-hover);
    border-color: hsl(var(--primary) / 0.2);
    background: linear-gradient(
      135deg,
      hsl(var(--card)) 0%,
      hsl(var(--primary-soft)) 100%
    );

    &::before {
      opacity: 1;
    }
  }
`;

/* 搜索结果操作区 */
export const SearchResultActions = styled.div`
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-shrink: 0;
`;
