// info 项目集列表视图行（图标 + 名称/描述 + 成员数 + 徽标 + 星标/菜单）
import React from 'react';
import { Dropdown } from 'antd';
import {
  AppstoreOutlined,
  DeleteOutlined,
  EditOutlined,
  EllipsisOutlined,
  StarFilled,
  StarOutlined,
} from '@ant-design/icons';
import type { ProjectGroupListItem } from '../../../../../../../../../../../main/utils/nodeServer/types/project/groupTypes';
import { useWindowWrapperConfigContext } from '../../../../../../../../../providers/windowWrapperConfig';
import { TypeIconBadges } from './TypeIconBadges';
import {
  ListActions,
  ListCount,
  ListDesc,
  ListIconBlock,
  ListMain,
  ListName,
  ListRow,
  MenuTrigger,
  StarButton,
} from '../cardStyles';

// info 列表行入参（与 GroupCard 一致）
interface GroupListRowProps {
  group: ProjectGroupListItem;
  topLoading: boolean;
  onOpen: (group: ProjectGroupListItem) => void;
  onEdit: (group: ProjectGroupListItem) => void;
  onDelete: (group: ProjectGroupListItem) => void;
  onToggleTop: (group: ProjectGroupListItem) => void;
}

// info 列表行组件
export const GroupListRow = ({
  group,
  topLoading,
  onOpen,
  onEdit,
  onDelete,
  onToggleTop,
}: GroupListRowProps) => {
  // info 当前窗口容器 id（下拉弹层挂载点，避免被其他窗口遮挡）
  const { containerId } = useWindowWrapperConfigContext();
  // info 阻止行点击冒泡
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  // info ⋮ 菜单
  const menu = {
    items: [
      { key: 'edit', icon: <EditOutlined />, label: '编辑' },
      { key: 'delete', icon: <DeleteOutlined />, label: '删除', danger: true },
    ],
    onClick: ({ key }: { key: string }) => {
      if (key === 'edit') onEdit(group);
      if (key === 'delete') onDelete(group);
    },
  };

  return (
    <ListRow onClick={() => onOpen(group)}>
      {/* 图标 */}
      <ListIconBlock>
        <AppstoreOutlined />
      </ListIconBlock>
      {/* 名称 + 描述 */}
      <ListMain>
        <ListName title={group.name}>{group.name}</ListName>
        <ListDesc title={group.description || undefined}>
          {group.description || '暂无描述'}
        </ListDesc>
      </ListMain>
      {/* 成员数 */}
      <ListCount>
        {group.memberCount > 0 ? `${group.memberCount} 个项目` : '未绑定项目'}
      </ListCount>
      {/* 类型徽标 */}
      <TypeIconBadges icons={group.typeIcons} />
      {/* 操作 */}
      <ListActions>
        <StarButton
          $active={!!group.isTop}
          title={group.isTop ? '取消置顶' : '置顶'}
          loading={topLoading}
          onClick={(e) => {
            stop(e);
            onToggleTop(group);
          }}
        >
          {group.isTop ? <StarFilled /> : <StarOutlined />}
        </StarButton>
        <Dropdown
          menu={menu}
          trigger={['click']}
          getPopupContainer={() =>
            containerId
              ? (document.querySelector(`#${containerId}`) as HTMLElement)
              : document.body
          }
        >
          <MenuTrigger onClick={stop}>
            <EllipsisOutlined />
          </MenuTrigger>
        </Dropdown>
      </ListActions>
    </ListRow>
  );
};
