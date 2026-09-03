// info 项目集网格卡片（Dropbox 风格：居中大图标 + 星标置顶 + ⋮ 菜单 + 底部统计与类型徽标）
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
  CardBottomRow,
  CardDivider,
  CardIconBlock,
  CardName,
  CardTopRow,
  CardWrapper,
  CountText,
  MenuTrigger,
  StarButton,
} from '../cardStyles';

// info 卡片入参
interface GroupCardProps {
  // info 项目集数据
  group: ProjectGroupListItem;
  // info 该组置顶请求进行中
  topLoading: boolean;
  // info 打开详情
  onOpen: (group: ProjectGroupListItem) => void;
  // info 编辑
  onEdit: (group: ProjectGroupListItem) => void;
  // info 删除
  onDelete: (group: ProjectGroupListItem) => void;
  // info 切换置顶
  onToggleTop: (group: ProjectGroupListItem) => void;
}

// info 项目集网格卡片
export const GroupCard = ({
  group,
  topLoading,
  onOpen,
  onEdit,
  onDelete,
  onToggleTop,
}: GroupCardProps) => {
  // info 当前窗口容器 id（下拉弹层挂载点，避免被其他窗口遮挡）
  const { containerId } = useWindowWrapperConfigContext();
  // info 阻止卡片点击冒泡
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  // info ⋮ 菜单（编辑/删除）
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
    <CardWrapper onClick={() => onOpen(group)}>
      {/* 顶部：星标 + 菜单 */}
      <CardTopRow>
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
      </CardTopRow>
      {/* 居中大图标 */}
      <CardIconBlock>
        <AppstoreOutlined />
      </CardIconBlock>
      {/* 名称 */}
      <CardName title={group.name}>{group.name}</CardName>
      <CardDivider />
      {/* 底部：成员数 + 类型徽标 */}
      <CardBottomRow>
        <CountText>
          {group.memberCount > 0 ? `${group.memberCount} 个项目` : '未绑定项目'}
        </CountText>
        <TypeIconBadges icons={group.typeIcons} />
      </CardBottomRow>
    </CardWrapper>
  );
};
