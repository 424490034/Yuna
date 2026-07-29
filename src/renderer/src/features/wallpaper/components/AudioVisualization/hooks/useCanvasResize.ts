import { useEffect, useRef } from 'react';
import { getCanvasSize, setCanvasSize, type CanvasSize } from '../utils/canvas';

export const useCanvasResize = (
  wrapperRef: React.RefObject<HTMLDivElement | null>,
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  onResize: (size: CanvasSize) => void,
) => {
  const onResizeRef = useRef(onResize);
  onResizeRef.current = onResize;

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const canvas = canvasRef.current;
    if (!wrapper || !canvas) return;

    const apply = () => {
      const size = getCanvasSize(wrapper);
      if (!size) return;
      setCanvasSize(canvas, size);
      onResizeRef.current(size);
    };

    apply();

    const ro = new ResizeObserver(() => {
      apply();
    });
    ro.observe(wrapper);

    return () => {
      ro.disconnect();
    };
  }, [canvasRef, wrapperRef]);
};

