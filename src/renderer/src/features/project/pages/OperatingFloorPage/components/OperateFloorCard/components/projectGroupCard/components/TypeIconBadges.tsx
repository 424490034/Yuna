// info 项目类型徽标组（列表接口 typeIcons 渲染，三视图共用；空时展示本应用默认徽标）
import React from 'react';
import { AppstoreOutlined } from '@ant-design/icons';
import { typeIconColor } from '../../../../../../../consts/typeIconColor';
import { AppBadgeChip, BadgeRow, OverflowChip, TypeIconChip } from '../cardStyles';

interface TypeIconBadgesProps {
  // info 类型集合（query 接口聚合返回）
  icons: string[];
}

// info 类型徽标组组件
export const TypeIconBadges = ({ icons }: TypeIconBadgesProps) => {
  // info 防御性过滤空值（详情接口 projectType 可能为空）后再去重（typeIcons 可能含重复值，避免 key 撞键）
  const uniqueIcons = [
    ...new Set(icons.filter((icon): icon is string => !!icon)),
  ];
  // info 空集合：本应用默认图标徽标
  if (!uniqueIcons.length) {
    return (
      <BadgeRow>
        <AppBadgeChip title="本应用">
          <AppstoreOutlined />
        </AppBadgeChip>
      </BadgeRow>
    );
  }
  // info 最多展示 3 个 + 溢出计数
  return (
    <BadgeRow>
      {uniqueIcons.slice(0, 3).map((type) => (
        <TypeIconChip key={type} $bg={typeIconColor(type)} title={type}>
          {type.slice(0, 2).toUpperCase()}
        </TypeIconChip>
      ))}
      {uniqueIcons.length > 3 && (
        <OverflowChip>+{uniqueIcons.length - 3}</OverflowChip>
      )}
    </BadgeRow>
  );
};
