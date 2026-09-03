// info 项目集空状态引导卡（三态共用，对齐设计图白卡语言：大圆角 + 柔和阴影 + 主按钮）
import React from 'react';
import { FolderOpenOutlined, PlusOutlined } from '@ant-design/icons';
import {
  EmptyAction,
  EmptyCard,
  EmptyDesc,
  EmptyIconWrap,
  EmptyTitle,
} from '../listStyles';

// info 空状态入参
interface GroupEmptyStateProps {
  // info 创建项目集回调
  onCreate: () => void;
}

// info 项目集空状态组件
export const GroupEmptyState = ({ onCreate }: GroupEmptyStateProps) => {
  return (
    <EmptyCard>
      {/* 浅蓝圆形图标底 */}
      <EmptyIconWrap>
        <FolderOpenOutlined />
      </EmptyIconWrap>
      {/* 标题 */}
      <EmptyTitle>暂无项目集</EmptyTitle>
      {/* 副文案 */}
      <EmptyDesc>创建项目集，将相关项目组织在一起</EmptyDesc>
      {/* 创建主按钮 */}
      <EmptyAction type="primary" icon={<PlusOutlined />} onClick={onCreate}>
        创建项目集
      </EmptyAction>
    </EmptyCard>
  );
};
