/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Settings 页面样式组件
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css } from 'styled-components';
import {
  gradientShift,
} from '../../styles/animations';

/* 页面容器 */
export const PageContainer = styled.div`
  display: flex;
  flex-direction: column;
  margin: -1.5rem;
  background: hsl(var(--background));
  height: 100%;
  min-height: 600px;
  overflow: hidden;
`;

/* 内容包装器 */
export const ContentWrapper = styled.div`
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 2.5rem;
  padding-top: 4rem;
`;

/* 头部区域 */
export const HeaderSection = styled.div`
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
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;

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

/* 内容滚动区域 */
export const ContentScrollArea = styled.div`
  flex: 1;
  overflow-y: auto;
  padding-right: 0.5rem;
  padding-bottom: 2.5rem;
  min-height: 0;
  margin-right: -0.5rem;
`;

/* 内容区块 */
export const ContentSection = styled.div`
  position: relative;
  margin-bottom: 3rem;

  &:last-child {
    margin-bottom: 0;
  }
`;

/* 区块标题 */
export const SectionTitle = styled.h2`
  position: relative;
  font-size: 1.875rem;
  color: hsl(var(--foreground));
  margin-bottom: 1.5rem;
  font-weight: 400;
  letter-spacing: -0.025em;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
`;

/* 设置项容器 */
export const SettingsItem = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 0;
`;

/* 设置项信息 */
export const SettingsItemInfo = styled.div`
  flex: 1;
`;

/* 设置项标签 */
export const SettingsItemLabel = styled.p`
  position: relative;
  font-size: 15px;
  font-weight: 500;
  color: hsl(var(--foreground));
`;

/* 设置项描述 */
export const SettingsItemDescription = styled.p`
  position: relative;
  font-size: 13px;
  color: hsl(var(--muted-foreground));
  margin-top: 0.25rem;
`;

/* 主题按钮组 */
export const ThemeButtonGroup = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
`;

/* 状态徽章容器 */
export const StatusBadgeContainer = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
`;

/* 状态徽章 */
export const StatusBadge = styled.div<{
  $variant: 'success' | 'error' | 'default';
}>`
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.375rem 0.75rem;
  border-radius: 9999px;
  font-size: 13px;
  font-weight: 500;
  border: 1px solid transparent;
  transition:
    box-shadow var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  ${(props) => {
    switch (props.$variant) {
      case 'success':
        return css`
          background: linear-gradient(
            135deg,
            hsl(var(--success) / 0.1) 0%,
            hsl(var(--success) / 0.05) 100%
          );
          color: hsl(var(--success));
          border-color: hsl(var(--success) / 0.2);
          box-shadow: 0 0 12px hsl(var(--success) / 0.15);
        `;
      case 'error':
        return css`
          background: linear-gradient(
            135deg,
            hsl(var(--destructive) / 0.1) 0%,
            hsl(var(--destructive) / 0.05) 100%
          );
          color: hsl(var(--destructive));
          border-color: hsl(var(--destructive) / 0.2);
          box-shadow: 0 0 12px hsl(var(--destructive) / 0.15);
        `;
      default:
        return css`
          background: hsl(var(--foreground) / 0.05);
          color: hsl(var(--muted-foreground));
          border-color: transparent;
        `;
    }
  }}

  &:hover {
    transform: translateY(-1px);
  }
`;

/* 状态指示点 */
export const StatusDot = styled.div<{ $variant: 'success' | 'error' | 'default' }>`
  position: relative;
  width: 0.375rem;
  height: 0.375rem;
  border-radius: 9999px;

  ${(props) => {
    switch (props.$variant) {
      case 'success':
        return css`
          background: hsl(var(--success));
          box-shadow: 0 0 6px hsl(var(--success) / 0.6);
        `;
      case 'error':
        return css`
          background: hsl(var(--destructive));
          box-shadow: 0 0 6px hsl(var(--destructive) / 0.6);
        `;
      default:
        return css`
          background: hsl(var(--muted-foreground));
        `;
    }
  }}
`;

/* 日志容器 */
export const LogContainer = styled.div`
  position: relative;
  padding: 1rem;
  border-radius: 1rem;
  background: var(--gradient-card);
  border: 1px solid hsl(var(--border) / 0.3);
  box-shadow: var(--shadow-primary);
`;

/* 日志头部 */
export const LogHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.75rem;
`;

/* 日志标题 */
export const LogTitle = styled.p`
  position: relative;
  font-weight: 500;
  font-size: 14px;
  color: hsl(var(--foreground));
`;

/* 日志内容 */
export const LogContent = styled.pre`
  position: relative;
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  background: hsl(var(--card));
  padding: 1rem;
  border-radius: 0.75rem;
  max-height: 15rem;
  overflow: auto;
  white-space: pre-wrap;
  font-family: monospace;
  border: 1px solid hsl(var(--border) / 0.3);
`;

/* 代理设置网格 */
export const ProxySettingsGrid = styled.div`
  display: grid;
  grid-template-columns: 1fr;
  gap: 1rem;

  @media (min-width: 640px) {
    grid-template-columns: repeat(2, 1fr);
  }
`;

/* 代理设置项 */
export const ProxySettingsItem = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`;

/* 诊断结果容器 */
export const DiagnosticResultContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.3);
  padding: 1.25rem;
  background: var(--gradient-card);
  box-shadow: var(--shadow-primary);
`;

/* 诊断结果网格 */
export const DiagnosticResultGrid = styled.div`
  display: grid;
  gap: 0.75rem;

  @media (min-width: 768px) {
    grid-template-columns: repeat(2, 1fr);
  }
`;

/* 诊断输出区 */
export const DiagnosticOutputSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`;

/* 诊断输出标题 */
export const DiagnosticOutputTitle = styled.p`
  position: relative;
  font-size: 12px;
  font-weight: 600;
  color: hsl(var(--foreground));
`;

/* 诊断输出内容 */
export const DiagnosticOutputContent = styled.pre`
  position: relative;
  max-height: 18rem;
  overflow: auto;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--card));
  padding: 0.75rem;
  font-size: 11px;
  font-family: monospace;
  white-space: pre-wrap;
  word-break: break-all;
`;

/* 遥测容器 */
export const TelemetryContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.3);
  padding: 1.25rem;
  background: var(--gradient-card);
  box-shadow: var(--shadow-primary);
`;

/* 遥测徽章行 */
export const TelemetryBadgeRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
`;

/* 遥测内容区 */
export const TelemetryContentArea = styled.div`
  position: relative;
  max-height: 20rem;
  overflow: auto;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--card));
`;

/* 遥测聚合区 */
export const TelemetryAggregateSection = styled.div`
  position: relative;
  border-bottom: 1px solid hsl(var(--border) / 0.2);
  background: hsl(var(--muted) / 0.3);
  padding: 0.75rem;
`;

/* 遥测聚合标题 */
export const TelemetryAggregateTitle = styled.p`
  position: relative;
  margin-bottom: 0.75rem;
  font-size: 12px;
  font-weight: 600;
  color: hsl(var(--muted-foreground));
`;

/* 遥测条目列表 */
export const TelemetryEntryList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.75rem;
`;

/* 遥测条目 */
export const TelemetryEntry = styled.div`
  position: relative;
  border-radius: 0.5rem;
  border: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--muted) / 0.3);
  padding: 0.75rem;
`;

/* 遥测条目头部 */
export const TelemetryEntryHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.5rem;
`;

/* 遥测条目事件名 */
export const TelemetryEntryEvent = styled.span`
  position: relative;
  font-weight: 600;
  color: hsl(var(--foreground));
`;

/* 遥测条目时间 */
export const TelemetryEntryTime = styled.span`
  position: relative;
  font-size: 11px;
  color: hsl(var(--muted-foreground));
`;

/* 遥测条目内容 */
export const TelemetryEntryContent = styled.pre`
  position: relative;
  white-space: pre-wrap;
  font-size: 11px;
  color: hsl(var(--muted-foreground));
  overflow-x: auto;
`;

/* 关于区块 */
export const AboutSection = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  font-size: 14px;
  color: hsl(var(--muted-foreground));
`;

/* 关于文本 */
export const AboutText = styled.p`
  position: relative;
`;

/* 关于强调文本 */
export const AboutStrong = styled.strong`
  position: relative;
  color: hsl(var(--foreground));
  font-weight: 600;
`;

/* 关于链接区 */
export const AboutLinks = styled.div`
  display: flex;
  gap: 1rem;
  padding-top: 0.75rem;
`;

/* 开关行容器 */
export const SwitchRow = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.3);
  padding: 1.25rem;
  background: var(--gradient-card);
  transition:
    border-color var(--duration-normal) var(--ease-smooth),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover {
    border-color: hsl(var(--primary) / 0.2);
    box-shadow: var(--shadow-primary);
  }
`;

/* 设置行 */
export const SettingsRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 0;
`;

/* 设置行信息 */
export const SettingsRowInfo = styled.div`
  flex: 1;
`;

/* 设置行标签 */
export const SettingsRowLabel = styled.p`
  position: relative;
  font-size: 14px;
  font-weight: 500;
  color: hsl(var(--foreground));
`;

/* 设置行描述 */
export const SettingsRowDescription = styled.p`
  position: relative;
  font-size: 13px;
  color: hsl(var(--muted-foreground));
  margin-top: 0.25rem;
`;
