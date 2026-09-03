// info 项目集三态视图切换器（列表/网格/紧凑）
import React from 'react';
import {
  AppstoreOutlined,
  TableOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { SwitcherButton, SwitcherWrapper } from '../listStyles';

// info 视图模式类型
export type ProjectGroupViewMode = 'list' | 'grid' | 'compact';

interface ViewSwitcherProps {
  // info 当前模式
  value: ProjectGroupViewMode;
  // info 切换回调
  onChange: (mode: ProjectGroupViewMode) => void;
}

// info 视图切换器组件
export const ViewSwitcher = ({ value, onChange }: ViewSwitcherProps) => {
  // info 三个视图选项
  const options = [
    { key: 'list', icon: <UnorderedListOutlined />, title: '列表视图' },
    { key: 'grid', icon: <AppstoreOutlined />, title: '网格视图' },
    { key: 'compact', icon: <TableOutlined />, title: '紧凑视图' },
  ] as const;

  return (
    <SwitcherWrapper>
      {/* 逐个渲染切换按钮 */}
      {options.map((option) => (
        <SwitcherButton
          key={option.key}
          className={value === option.key ? 'active' : ''}
          title={option.title}
          onClick={() => onChange(option.key)}
        >
          {option.icon}
        </SwitcherButton>
      ))}
    </SwitcherWrapper>
  );
};
