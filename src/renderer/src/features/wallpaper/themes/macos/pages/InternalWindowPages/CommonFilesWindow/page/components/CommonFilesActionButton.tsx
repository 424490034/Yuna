import { KeyboardEvent, memo, MouseEvent, ReactNode, useCallback } from 'react';
import { CommonFileItem } from '../../../../../../../../../apis/commonFiles';

// info 常用文件操作按钮参数
export type CommonFilesActionButtonProps = {
  as: React.ElementType;
  className?: string;
  children: ReactNode;
  item: CommonFileItem;
  selected: boolean;
  title?: string;
  role: string;
  onSelect: (item: CommonFileItem) => void;
  onOpen: (item: CommonFileItem) => void;
  onContextMenu: (
    event: MouseEvent<HTMLButtonElement>,
    item: CommonFileItem,
  ) => void;
};

// info 常用文件操作按钮
export const CommonFilesActionButton = memo(function CommonFilesActionButton({
  as: Component,
  className,
  children,
  item,
  selected,
  role,
  onSelect,
  onOpen,
  onContextMenu,
}: CommonFilesActionButtonProps) {
  // info 点击选中文件项
  const handleClick = useCallback(() => {
    onSelect(item);
  }, [item, onSelect]);

  // info 双击打开文件项
  const handleDoubleClick = useCallback(() => {
    onOpen(item);
  }, [item, onOpen]);

  // info 键盘打开文件项
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;

      event.preventDefault();
      onOpen(item);
    },
    [item, onOpen],
  );

  // info 打开文件项右键菜单
  const handleContextMenu = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      onContextMenu(event, item);
    },
    [item, onContextMenu],
  );

  return (
    <Component
      className={className}
      type="button"
      role={role}
      data-selected={selected ? 'true' : undefined}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
      onContextMenu={handleContextMenu}
    >
      {children}
    </Component>
  );
});
