import { useCallback, useMemo } from 'react';
import type { MouseEvent } from 'react';
import type { CommonFileItem } from '../../../../../../../../../apis/commonFiles';
import type { DesktopFileViewMode } from '../../../../../providers';
import { CommonFilesEmpty } from './CommonFilesEmpty';
import { CommonFilesGroupedView } from './CommonFilesGroupedView';

// info 常用文件虚拟视口信息
export type CommonFilesVirtualViewport = {
  width: number;
  height: number;
  scrollTop: number;
};

// info 文件网格组件参数
export type CommonFilesGridProps = {
  items: CommonFileItem[];
  selectedPath: string;
  viewMode: DesktopFileViewMode;
  viewport: CommonFilesVirtualViewport;
  onSelect: (item: CommonFileItem) => void;
  onOpen: (item: CommonFileItem) => void;
  onContextMenu: (
    event: MouseEvent<HTMLButtonElement>,
    item: CommonFileItem,
  ) => void;
};

// info 常用文件网格
export const CommonFilesGrid = ({
  items,
  selectedPath,
  viewMode,
  viewport,
  onSelect,
  onOpen,
  onContextMenu,
}: CommonFilesGridProps) => {
  // info 选中文件项
  const handleSelect = useCallback(
    (item: CommonFileItem) => {
      onSelect(item);
    },
    [onSelect],
  );

  // info 打开文件项
  const handleOpen = useCallback(
    (item: CommonFileItem) => {
      onOpen(item);
    },
    [onOpen],
  );

  // info 当前文件分组内容
  const contentView = useMemo(() => {
    return (
      <CommonFilesGroupedView
        items={items}
        selectedPath={selectedPath}
        viewMode={viewMode}
        viewport={viewport}
        onSelect={handleSelect}
        onOpen={handleOpen}
        onContextMenu={onContextMenu}
      />
    );
  }, [handleOpen, handleSelect, items, onContextMenu, selectedPath, viewMode, viewport]);

  if (!items.length) return <CommonFilesEmpty />;

  return contentView;
};
