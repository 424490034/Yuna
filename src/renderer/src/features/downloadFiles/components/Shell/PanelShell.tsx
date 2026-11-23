import React from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 面板外壳属性 */
export interface PanelShellProps {
  /** 标题 */
  title: React.ReactNode;
  /** 标题右侧操作区 */
  actions?: React.ReactNode;
  /** 底部区域 */
  footer?: React.ReactNode;
  /** 内容区附加内边距 */
  contentPadding?: string;
  /** 内容 */
  children: React.ReactNode;
}

/** 面板根元素 */
const Shell = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--dl-background);
`;

/** 面板头部 */
const Header = styled.header`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  flex-shrink: 0;
  padding: 26px 24px 14px;
  min-height: 86px;
`;

/** 标题 */
const Title = styled.h1`
  margin: 0;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.panel};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  letter-spacing: -0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  user-select: none;
`;

/** 操作区 */
const Actions = styled.div`
  position: relative;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
  justify-content: flex-end;
  min-height: 40px;
`;

/** 内容区 */
const Content = styled.div<{ $padding?: string }>`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  padding: ${(props) => props.$padding ?? '0 24px'};
`;

/** 底部区 */
const Footer = styled.footer`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-shrink: 0;
  padding: 14px 24px;
  border-top: 1px solid var(--dl-border);
`;

/**
 * 下载中心面板外壳
 * @param props 面板属性
 * @returns 面板元素
 */
export const PanelShell: React.FC<PanelShellProps> = ({
  title,
  actions,
  footer,
  contentPadding,
  children,
}: PanelShellProps) => {
  return (
    <Shell>
      <Header>
        <Title>{title}</Title>
        {actions ? <Actions>{actions}</Actions> : null}
      </Header>
      <Content $padding={contentPadding}>{children}</Content>
      {footer ? <Footer>{footer}</Footer> : null}
    </Shell>
  );
};
