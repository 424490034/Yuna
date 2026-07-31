import { DragEvent, useCallback, useMemo, useState } from 'react';

// info 常用文件拖拽交互模型
export const useCommonFilesDrag = (onDropFiles: (paths: string[]) => Promise<void>) => {
  const [isDragging, setIsDragging] = useState(false);

  // info 收集拖拽文件真实路径
  const getDropFilePaths = useCallback((event: DragEvent<HTMLElement>): string[] => {
    return Array.from(event.dataTransfer.files)
      .map((file) => window.electron?.utils.onQueryFilePath(file))
      .filter((filePath): filePath is string => Boolean(filePath));
  }, []);

  // info 拖拽进入页面
  const handleDragEnter = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(true);
  }, []);

  // info 拖拽悬停页面
  const handleDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setIsDragging(true);
  }, []);

  // info 拖拽离开页面
  const handleDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();

    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;

    setIsDragging(false);
  }, []);

  // info 拖拽放入页面
  const handleDrop = useCallback(
    async (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      setIsDragging(false);
      await onDropFiles(getDropFilePaths(event));
    },
    [getDropFilePaths, onDropFiles],
  );

  // info 拖拽事件绑定
  const dragHandlers = useMemo(() => ({
    onDragEnter: handleDragEnter,
    onDragLeave: handleDragLeave,
    onDragOver: handleDragOver,
    onDrop: handleDrop,
  }), [handleDragEnter, handleDragLeave, handleDragOver, handleDrop]);

  return {
    dragHandlers,
    isDragging,
  };
};
