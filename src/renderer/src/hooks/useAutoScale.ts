import { useState, useEffect } from 'react';
import { useResizeDetector } from 'react-resize-detector';

type Options = {
  designWidth?: number;
  designHeight?: number;
};

export function useAutoScale(options: Options = {}) {
  const { designWidth = 1920, designHeight = 1080 } = options;
  const [scale, setScale] = useState(1);

  const { width, height, ref } = useResizeDetector({
    refreshMode: 'debounce',
    refreshRate: 300,
    handleHeight: true,
    handleWidth: true,
  });

  useEffect(() => {
    if (!width || !height) return;

    const scaleX = width / designWidth;
    const scaleY = height / designHeight;
    const newScale = Math.min(scaleX, scaleY);

    setScale(newScale);
  }, [width, height, designWidth, designHeight]);

  return {
    scale,
    ref,
  };
}
