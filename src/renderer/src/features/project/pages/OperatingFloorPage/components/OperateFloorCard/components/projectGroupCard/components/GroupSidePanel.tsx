// info 项目集右侧面板（滑入过渡：关闭行 + 详情态/编辑态切换）
import React from 'react';
import { CloseOutlined } from '@ant-design/icons';
import type {
  EditProjectGroupRequest,
  ProjectGroupListItem,
} from '../../../../../../../../../../../main/utils/nodeServer/types/project/groupTypes';
import { GroupDetailPanel } from './GroupDetailPanel';
import { GroupEditPanel } from './GroupEditPanel';
import { PanelCloseRow, SidePanel } from '../listStyles';

// info 面板模式（hidden=不展示 / detail=详情 / edit=编辑）
export type PanelMode = 'hidden' | 'detail' | 'edit';

// info 右侧面板入参
interface GroupSidePanelProps {
  // info 面板模式
  panelMode: PanelMode;
  // info 面板目标组（编辑态 null = 新建）
  activeGroup: ProjectGroupListItem | null;
  // info 面板打开信号（变化时重置面板内部状态）
  openSignal: number;
  // info 置顶请求进行中的组 id
  topLoadingId: number | null;
  // info 收起面板
  onClosePanel: () => void;
  // info 从详情切换到编辑面板
  onEditFromDetail: () => void;
  // info 删除项目集（详情面板）
  onDelete: (group?: ProjectGroupListItem) => void;
  // info 切换置顶（详情面板按 id 调用）
  onToggleTop: (id: number, next: 0 | 1) => void;
  // info 提交创建/编辑
  onSubmit: (req: EditProjectGroupRequest) => Promise<void>;
}

// info 右侧面板组件
export const GroupSidePanel = ({
  panelMode,
  activeGroup,
  openSignal,
  topLoadingId,
  onClosePanel,
  onEditFromDetail,
  onDelete,
  onToggleTop,
  onSubmit,
}: GroupSidePanelProps) => {
  return (
    <SidePanel $visible={panelMode !== 'hidden'}>
      {panelMode !== 'hidden' && (
        <>
          {/* 面板关闭行 */}
          <PanelCloseRow>
            <span className="action-item" onClick={onClosePanel}>
              <CloseOutlined />
            </span>
          </PanelCloseRow>
          {/* 详情态 / 编辑态 */}
          {panelMode === 'detail' && activeGroup ? (
            <GroupDetailPanel
              groupId={activeGroup.id}
              isTop={!!activeGroup.isTop}
              topLoading={topLoadingId === activeGroup.id}
              onEdit={onEditFromDetail}
              onDelete={onDelete}
              onToggleTop={(next) => onToggleTop(activeGroup.id, next)}
            />
          ) : (
            <GroupEditPanel
              editing={
                activeGroup
                  ? {
                      id: activeGroup.id,
                      name: activeGroup.name,
                      description: activeGroup.description,
                    }
                  : null
              }
              openSignal={openSignal}
              onSubmit={onSubmit}
              onCancel={onClosePanel}
            />
          )}
        </>
      )}
    </SidePanel>
  );
};
