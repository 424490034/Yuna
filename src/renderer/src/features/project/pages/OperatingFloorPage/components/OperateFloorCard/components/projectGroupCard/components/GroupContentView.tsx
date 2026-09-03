// info 项目集内容三态视图（空态优先 / 列表 / 紧凑 / 网格 + 网格新建入口卡）
import React from 'react';
import { Col } from 'antd';
import { AppstoreAddOutlined } from '@ant-design/icons';
import type { ProjectGroupListItem } from '../../../../../../../../../../../main/utils/nodeServer/types/project/groupTypes';
import { GroupCard } from './GroupCard';
import { GroupCompactCard } from './GroupCompactCard';
import { GroupEmptyState } from './GroupEmptyState';
import { GroupListRow } from './GroupListRow';
import type { ProjectGroupViewMode } from './ViewSwitcher';
import {
  CompactGrid,
  CreateCardWrapper,
  ListWrapper,
  StyledRow,
} from '../listStyles';

// info 视图组件公共回调形状
interface ViewCallbacksShape {
  // info 打开详情
  onOpen: (group: ProjectGroupListItem) => void;
  // info 编辑
  onEdit: (group: ProjectGroupListItem) => void;
  // info 删除
  onDelete: (group?: ProjectGroupListItem) => void;
  // info 切换置顶
  onToggleTop: (group: ProjectGroupListItem) => void;
}

// info 内容三态视图入参
interface GroupContentViewProps {
  // info 项目集列表
  groupList: ProjectGroupListItem[];
  // info 当前视图模式
  viewMode: ProjectGroupViewMode;
  // info 视图组件公共回调
  viewCallbacks: ViewCallbacksShape;
  // info 指定组置顶 loading
  isTopLoading: (group: ProjectGroupListItem) => boolean;
  // info 打开新建面板
  onCreate: () => void;
}

// info 内容三态视图组件
export const GroupContentView = ({
  groupList,
  viewMode,
  viewCallbacks,
  isTopLoading,
  onCreate,
}: GroupContentViewProps) => {
  // info 空态优先于视图分支（三态共用）
  if (groupList.length === 0) {
    return <GroupEmptyState onCreate={onCreate} />;
  }
  // info 列表视图
  if (viewMode === 'list') {
    return (
      <ListWrapper>
        {groupList.map((group) => (
          <GroupListRow
            key={group.id}
            group={group}
            topLoading={isTopLoading(group)}
            {...viewCallbacks}
          />
        ))}
      </ListWrapper>
    );
  }
  // info 紧凑视图
  if (viewMode === 'compact') {
    return (
      <CompactGrid>
        {groupList.map((group) => (
          <GroupCompactCard
            key={group.id}
            group={group}
            onOpen={viewCallbacks.onOpen}
          />
        ))}
      </CompactGrid>
    );
  }
  // info 网格视图（新建入口卡片保留在网格分支）
  return (
    <StyledRow gutter={16}>
      {groupList.map((group) => (
        <Col
          xs={{ flex: '100%' }}
          sm={{ flex: '50%' }}
          md={{ flex: '40%' }}
          lg={{ flex: '20%' }}
          key={group.id}
          style={{ marginBottom: 12 }}
        >
          <GroupCard
            group={group}
            topLoading={isTopLoading(group)}
            {...viewCallbacks}
          />
        </Col>
      ))}
      <Col
        xs={{ flex: '100%' }}
        sm={{ flex: '50%' }}
        md={{ flex: '40%' }}
        lg={{ flex: '20%' }}
        style={{ marginBottom: 12 }}
      >
        <CreateCardWrapper onClick={onCreate}>
          <AppstoreAddOutlined />
          <span>新建项目集</span>
        </CreateCardWrapper>
      </Col>
    </StyledRow>
  );
};
