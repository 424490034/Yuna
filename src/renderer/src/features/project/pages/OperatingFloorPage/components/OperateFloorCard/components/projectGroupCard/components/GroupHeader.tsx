// info 项目集页头（顶栏标题/搜索/新建/刷新 + 分区行计数与视图切换器）
import React from 'react';
import { Tooltip } from 'antd';
import { FolderFilled, PlusOutlined, SyncOutlined } from '@ant-design/icons';
import { ViewSwitcher } from './ViewSwitcher';
import type { ProjectGroupViewMode } from './ViewSwitcher';
import {
  FolderChip,
  HeaderSearch,
  PageTitle,
  PlainIconButton,
  PrimaryIconButton,
  SectionLeft,
  SectionRow,
  SectionText,
  TopActions,
  TopBar,
} from '../listStyles';

// info 页头入参
interface GroupHeaderProps {
  // info 搜索关键字
  keyword: string;
  // info 列表请求进行中
  loading: boolean;
  // info 项目集总数
  total: number;
  // info 当前视图模式
  viewMode: ProjectGroupViewMode;
  // info 关键字变更
  onKeywordChange: (value: string) => void;
  // info 触发搜索（防抖）
  onSearch: (value: string) => void;
  // info 新建项目集
  onCreate: () => void;
  // info 刷新列表
  onRefresh: () => void;
  // info 切换视图
  onViewModeChange: (mode: ProjectGroupViewMode) => void;
}

// info 页头组件
export const GroupHeader = ({
  keyword,
  loading,
  total,
  viewMode,
  onKeywordChange,
  onSearch,
  onCreate,
  onRefresh,
  onViewModeChange,
}: GroupHeaderProps) => {
  return (
    <>
      {/* 顶栏：标题 + 搜索/新建/刷新 */}
      <TopBar>
        <PageTitle>项目集</PageTitle>
        <TopActions>
          <HeaderSearch
            value={keyword}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              onKeywordChange(e.target.value)
            }
            allowClear
            placeholder="按名称搜索"
            onSearch={(value: string) => onSearch(value)}
            loading={loading}
          />
          <Tooltip title="新建项目集">
            <PrimaryIconButton icon={<PlusOutlined />} onClick={onCreate} />
          </Tooltip>
          <Tooltip title="刷新">
            <PlainIconButton
              icon={<SyncOutlined spin={loading} />}
              onClick={onRefresh}
            />
          </Tooltip>
        </TopActions>
      </TopBar>
      {/* 分区行：文件夹 chip + 计数 + 视图切换器 */}
      <SectionRow>
        <SectionLeft>
          <FolderChip>
            <FolderFilled />
          </FolderChip>
          <SectionText>
            全部项目集<span className="count">{total} 个</span>
          </SectionText>
        </SectionLeft>
        <ViewSwitcher value={viewMode} onChange={onViewModeChange} />
      </SectionRow>
    </>
  );
};
