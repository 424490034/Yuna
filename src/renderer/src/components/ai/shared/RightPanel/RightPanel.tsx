// info RightPanel - 右侧面板容器（capability 模式）
// info 不再包含 Tab 标签栏，Tab 切换移至顶部工具栏 ChatShellHeader
// info 通过 RightPanelProvider 获取当前活跃面板并渲染其内容
import React from 'react';
import styled from 'styled-components';
import { CloseOutlined } from '@ant-design/icons';
import { useRightPanel } from './RightPanelProvider';

// info 右侧面板根容器
const PanelRoot = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: hsl(var(--card));
`;

// info 面板 Header — 标题 + 关闭按钮
const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  height: 40px;
  padding: 0 12px;
  border-bottom: 1px solid hsl(var(--border-subtle));
  background: hsl(var(--card));
  flex-shrink: 0;
`;

// info 面板标题
const PanelTitle = styled.span`
  flex: 1;
  font-size: 13px;
  font-weight: 500;
  color: hsl(var(--foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 关闭按钮
const CloseButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 4px;
  background-color: transparent;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  font-size: 12px;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    background-color: hsl(var(--accent));
    color: hsl(var(--accent-foreground));
  }
`;

// info 内容区
const ContentArea = styled.div`
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
`;

/**
 * RightPanel - 右侧面板容器。
 *
 * 不再包含 Tab 标签栏，Tab 切换移至顶部工具栏（ChatShellHeader）。
 * 通过 RightPanelProvider 获取当前活跃面板并渲染其内容。
 */
export const RightPanel: React.FC = () => {
  const { activeCapability, closePanel } = useRightPanel();

  return (
    <PanelRoot>
      <PanelHeader>
        <PanelTitle>
          {activeCapability?.icon} {activeCapability?.label ?? ''}
        </PanelTitle>
        <CloseButton
          type="button"
          title="关闭右侧面板"
          aria-label="关闭右侧面板"
          onClick={closePanel}
        >
          <CloseOutlined />
        </CloseButton>
      </PanelHeader>
      <ContentArea>{activeCapability?.component ?? null}</ContentArea>
    </PanelRoot>
  );
};