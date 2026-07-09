import { memo } from 'react';
import styled from 'styled-components';
import { Button, Segmented } from 'antd';
import { Color } from '../../../styles/Color';
import type { TerminalIntegrationLayoutMode } from '../types/terminalPane';

// 终端集成工具栏属性
interface TerminalIntegrationToolbarProps {
  layoutMode: TerminalIntegrationLayoutMode;
  paneCount: number;
  onLayoutModeChange: (mode: TerminalIntegrationLayoutMode) => void;
  onAddPane: () => void;
}

// 终端集成工具栏
export const TerminalIntegrationToolbar = memo<TerminalIntegrationToolbarProps>(({
  layoutMode,
  paneCount,
  onLayoutModeChange,
  onAddPane,
}) => {
  return (
    <ToolbarWrapper>
      <ToolbarLeft>
        <Segmented<TerminalIntegrationLayoutMode>
          size="small"
          value={layoutMode}
          options={[
            { label: 'Tab', value: 'tab' },
            { label: 'Grid', value: 'grid' },
          ]}
          onChange={onLayoutModeChange}
        />
        <PaneCountText>共 {paneCount} 个终端</PaneCountText>
      </ToolbarLeft>
      <ToolbarRight>
        <Button size="small" type="primary" onClick={onAddPane}>
          新增终端
        </Button>
      </ToolbarRight>
    </ToolbarWrapper>
  );
});

TerminalIntegrationToolbar.displayName = 'TerminalIntegrationToolbar';

// 工具栏容器
const ToolbarWrapper = styled.div`
  height: 36px;
  padding: 0 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  background-color: ${Color.EdgeChromeBackground};
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  -webkit-app-region: no-drag;
`;

// 工具栏左侧区域
const ToolbarLeft = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

// 工具栏右侧区域
const ToolbarRight = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// 终端数量文本
const PaneCountText = styled.span`
  font-size: 12px;
  color: ${Color.TextSecondary};
`;
