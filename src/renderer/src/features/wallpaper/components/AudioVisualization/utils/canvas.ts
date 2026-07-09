export type CanvasSize = { width: number; height: number; dpr: number };

export const getCanvasSize = (el: HTMLElement | null): CanvasSize | null => {
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(0, Math.floor(rect.width * dpr));
  const height = Math.max(0, Math.floor(rect.height * dpr));
  return { width, height, dpr };
};

export const setCanvasSize = (canvas: HTMLCanvasElement, size: CanvasSize) => {
  if (canvas.width !== size.width) canvas.width = size.width;
  if (canvas.height !== size.height) canvas.height = size.height;
  const cssWidth = size.width / size.dpr;
  const cssHeight = size.height / size.dpr;
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
};

