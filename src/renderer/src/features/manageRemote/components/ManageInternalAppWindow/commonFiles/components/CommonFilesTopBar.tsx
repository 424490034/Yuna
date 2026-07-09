import { memo, useCallback } from 'react';
import { Select } from 'antd';
import styled from 'styled-components';
import type {
  CommonFilesRootType,
} from '../../../../apis/commonFiles';
import { Color } from '../../../../../../styles/Color';
import { CommonFilesBreadcrumb } from './CommonFilesBreadcrumb';
import {
  CommonFilesRootOptions,
} from '../consts';
import type {
  CommonFilesBreadcrumbItem,
  DesktopFileViewMode,
} from '../types';

// info 常用文件根目录下拉选项
const RootSelectOptions = CommonFilesRootOptions.map((option) => ({
  label: option.label,
  value: option.rootType,
}));

// info 常用文件视图模式下拉选项
const ViewModeOptions: { label: string; value: DesktopFileViewMode }[] = [
  { label: '超大图标', value: 'extraLarge' },
  { label: '大图标', value: 'large' },
  { label: '中等图标', value: 'medium' },
  { label: '小图标', value: 'small' },
  { label: '列表', value: 'list' },
  { label: '详细信息', value: 'details' },
  { label: '平铺', value: 'tiles' },
  { label: '内容', value: 'content' },
];

// info 顶部工具栏参数
export type CommonFilesTopBarProps = {
  // info 当前选中的根目录类型
  selectedRootType: CommonFilesRootType;
  // info 当前视图模式
  viewMode: DesktopFileViewMode;
  // info 面包屑数据
  breadcrumbs: CommonFilesBreadcrumbItem[];
  // info 切换根目录
  onChangeRootType: (value: CommonFilesRootType) => void;
  // info 切换视图模式
  onChangeViewMode: (value: DesktopFileViewMode) => void;
  // info 跳转路径
  onOpenPath: (path: string) => void;
};

// info 常用文件顶部工具栏
export const CommonFilesTopBar = memo(function CommonFilesTopBar({
  selectedRootType,
  viewMode,
  breadcrumbs,
  onChangeRootType,
  onChangeViewMode,
  onOpenPath,
}: CommonFilesTopBarProps) {
  // info 根目录切换
  const handleRootTypeChange = useCallback(
    (value: CommonFilesRootType) => {
      onChangeRootType(value);
    },
    [onChangeRootType],
  );

  // info 视图模式切换
  const handleViewModeChange = useCallback(
    (value: DesktopFileViewMode) => {
      onChangeViewMode(value);
    },
    [onChangeViewMode],
  );

  return (
    <TopBarWrap>
      <Select<CommonFilesRootType>
        style={{ width: 120 }}
        value={selectedRootType}
        onChange={handleRootTypeChange}
        options={RootSelectOptions}
      />
      <CommonFilesBreadcrumb
        items={breadcrumbs}
        onOpenPath={onOpenPath}
      />
      <Select<DesktopFileViewMode>
        style={{ width: 130, marginLeft: 'auto' }}
        value={viewMode}
        onChange={handleViewModeChange}
        options={ViewModeOptions}
      />
    </TopBarWrap>
  );
});

// info 顶部工具栏样式
const TopBarWrap = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid ${Color.BorderColor};
`;
