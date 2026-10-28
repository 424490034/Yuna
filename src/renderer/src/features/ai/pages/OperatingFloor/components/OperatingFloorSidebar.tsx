// info OperatingFloor 左侧栏：项目/线程列表 + 工作区操作菜单
import React from 'react';
import styled from 'styled-components';
import { AgentLeftSidebar } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { OperatingFloorSidebarProps } from '../hooks/useOperatingFloorSidebar';
import type { OperatingFloorWorkspaceActionsApi } from '../hooks/useOperatingFloorWorkspaceActions';
import { OperatingFloorWorkspaceMenu } from './OperatingFloorWorkspaceMenu';

// info 侧栏槽位：固定宽度并撑满高度
const SidebarSlot = styled.aside`
  display: flex;
  flex-direction: column;
  width: 280px;
  min-width: 280px;
  height: 100%;
  min-height: 0;
  overflow: hidden;

  > .ref-left-agent-nest {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
`;

// info 侧栏属性
export interface OperatingFloorSidebarViewProps {
  // info 左侧栏属性
  sidebarProps: OperatingFloorSidebarProps;
  // info 工作区动作
  workspaceActions: OperatingFloorWorkspaceActionsApi;
}

// info 侧栏视图
export const OperatingFloorSidebar: React.FC<OperatingFloorSidebarViewProps> = ({
  sidebarProps,
  workspaceActions,
}) => (
  <SidebarSlot data-testid="operating-floor-sidebar">
    <AgentLeftSidebar {...sidebarProps} />
    <OperatingFloorWorkspaceMenu
      menu={workspaceActions.workspaceMenu}
      onClose={workspaceActions.closeWorkspaceMenu}
      onRename={workspaceActions.beginWorkspaceAliasEdit}
      onReveal={(path) => {
        void workspaceActions.revealWorkspaceInOs(path);
      }}
      onRemove={(path) => {
        void workspaceActions.removeWorkspaceFromSidebar(path);
      }}
    />
  </SidebarSlot>
);
