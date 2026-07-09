import React, { memo } from 'react';

/**
 * 缩放热区组件属性
 */
interface ResizeHandlesProps {
  /** 鼠标按下事件 */
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

/**
 * 缩放热区组件
 */
export const ResizeHandles = memo<ResizeHandlesProps>(({ onMouseDown }) => {
  return (
    <>
      <div className="resizecont topone">
        <div className="flex">
          <div
            className="conrsz cursor-nw-resize"
            data-op="1"
            onMouseDown={onMouseDown}
            data-vec="-1,-1"
          />
          <div
            className="edgrsz cursor-n-resize wdws"
            data-op="1"
            onMouseDown={onMouseDown}
            data-vec="-1,0"
          />
        </div>
      </div>
      <div className="resizecont leftone">
        <div className="h-full">
          <div
            className="edgrsz cursor-w-resize hdws"
            data-op="1"
            onMouseDown={onMouseDown}
            data-vec="0,-1"
          />
        </div>
      </div>
      <div className="resizecont rightone">
        <div className="h-full">
          <div
            className="edgrsz cursor-w-resize hdws"
            data-op="1"
            onMouseDown={onMouseDown}
            data-vec="0,1"
          />
        </div>
      </div>
      <div className="resizecont bottomone">
        <div className="flex">
          <div
            className="conrsz cursor-ne-resize"
            data-op="1"
            onMouseDown={onMouseDown}
            data-vec="1,-1"
          />
          <div
            className="edgrsz cursor-n-resize wdws"
            data-op="1"
            onMouseDown={onMouseDown}
            data-vec="1,0"
          />
          <div
            className="conrsz cursor-nw-resize"
            data-op="1"
            onMouseDown={onMouseDown}
            data-vec="1,1"
          />
        </div>
      </div>
    </>
  );
});

ResizeHandles.displayName = 'ResizeHandles';
