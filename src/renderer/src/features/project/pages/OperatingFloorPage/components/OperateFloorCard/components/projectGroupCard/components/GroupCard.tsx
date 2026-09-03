// info 项目集卡片组件（名称/描述/成员数/类型徽标 + hover 编辑删除操作）
import React from 'react';
import { EditOutlined, DeleteOutlined, AppstoreOutlined } from '@ant-design/icons';
import {
  CardActions,
  CardBottomRow,
  CardTopRow,
  GroupCardWrapper,
  GroupDesc,
  GroupIconBlock,
  GroupName,
  MemberCountText,
  TypeBadge,
} from '../styles';
import type { ProjectGroupListItem } from '../../../../../../../../../../../main/utils/nodeServer/types/project/groupTypes';

// info 卡片入参
interface GroupCardProps {
  // info 项目集数据
  group: ProjectGroupListItem;
  // info 编辑回调
  onEdit: (group: ProjectGroupListItem) => void;
  // info 删除回调
  onDelete: (group: ProjectGroupListItem) => void;
  // info 点击卡片（打开详情）
  onOpen: (group: ProjectGroupListItem) => void;
}

/** 项目集卡片 */
export const GroupCard = ({ group, onEdit, onDelete, onOpen }: GroupCardProps) => {
  // info 阻止卡片点击的操作回调包装
  const stopPropagation = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <GroupCardWrapper onClick={() => onOpen(group)}>
      {/* 顶部：图标 + hover 操作 */}
      <CardTopRow>
        <GroupIconBlock>
          <AppstoreOutlined />
        </GroupIconBlock>
        <CardActions className="group-card-actions">
          {/* 编辑 */}
          <span
            className="action-item"
            onClick={(e) => {
              stopPropagation(e);
              onEdit(group);
            }}
          >
            <EditOutlined />
          </span>
          {/* 删除 */}
          <span
            className="action-item"
            onClick={(e) => {
              stopPropagation(e);
              onDelete(group);
            }}
          >
            <DeleteOutlined />
          </span>
        </CardActions>
      </CardTopRow>
      {/* 中部：名称 + 描述 */}
      <GroupName title={group.name}>{group.name}</GroupName>
      <GroupDesc>{group.description || '暂无描述'}</GroupDesc>
      {/* 底部：类型徽标 + 成员数 */}
      <CardBottomRow>
        <div>
          {group.typeIcons.map((type) => (
            <TypeBadge key={type}>{type}</TypeBadge>
          ))}
        </div>
        <MemberCountText>{group.memberCount} 个项目</MemberCountText>
      </CardBottomRow>
    </GroupCardWrapper>
  );
};
