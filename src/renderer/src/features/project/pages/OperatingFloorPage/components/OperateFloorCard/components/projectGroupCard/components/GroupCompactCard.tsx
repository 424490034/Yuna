// info 项目集紧凑小卡（浏览态：图标 + 名称/成员数，点击开详情，操作收敛到详情面板）
import React from 'react';
import { AppstoreOutlined } from '@ant-design/icons';
import type { ProjectGroupListItem } from '../../../../../../../../../../../main/utils/nodeServer/types/project/groupTypes';
import {
  CompactCard,
  CompactCount,
  CompactMain,
  CompactName,
  ListIconBlock,
} from '../cardStyles';

// info 紧凑卡入参
interface GroupCompactCardProps {
  // info 当前项目集数据
  group: ProjectGroupListItem;
  // info 点击打开详情回调
  onOpen: (group: ProjectGroupListItem) => void;
}

// info 紧凑小卡组件
export const GroupCompactCard = ({ group, onOpen }: GroupCompactCardProps) => {
  return (
    <CompactCard onClick={() => onOpen(group)}>
      {/* 左侧图标 */}
      <ListIconBlock>
        <AppstoreOutlined />
      </ListIconBlock>
      {/* 右侧名称 + 成员数 */}
      <CompactMain>
        <CompactName title={group.name}>{group.name}</CompactName>
        <CompactCount>
          {group.memberCount > 0 ? `${group.memberCount} 个项目` : '未绑定项目'}
        </CompactCount>
      </CompactMain>
    </CompactCard>
  );
};
