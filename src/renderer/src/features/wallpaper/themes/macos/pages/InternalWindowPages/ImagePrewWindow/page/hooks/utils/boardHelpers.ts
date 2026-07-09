import { Point } from '../../consts/types';

export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export const getBoardPoint = (board: HTMLElement, ev: PointerEvent) => {
  const r = board.getBoundingClientRect();
  return { x: ev.clientX - r.left, y: ev.clientY - r.top };
};

export const getContentPoint = (
  board: HTMLElement,
  ev: PointerEvent,
  translateX: number,
  translateY: number,
  scale: number,
) => {
  const r = board.getBoundingClientRect();
  const sx = ev.clientX - r.left;
  const sy = ev.clientY - r.top;
  return {
    x: (sx - translateX) / scale,
    y: (sy - translateY) / scale,
  };
};

export const isTextInputTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA'
  );
};

export const createSvg = (width: number, height: number) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  return svg;
};

export const createPath = (d: string) => {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  return path;
};

export const createResizeHandles = (item: HTMLElement) => {
  ['nw', 'ne', 'sw', 'se'].forEach((dir) => {
    const handle = document.createElement('div');
    handle.className = `handle ${dir}`;
    handle.setAttribute('data-dir', dir);
    item.appendChild(handle);
  });
};

export const downloadDataUrl = (dataUrl: string, filename: string) => {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
};

export const canvasToBlobAsync = (
  canvas: HTMLCanvasElement,
  type = 'image/png',
  quality = 1,
) =>
  new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('blob-null'));
          return;
        }
        resolve(blob);
      }, type, quality);
    } catch (e) {
      reject(e);
    }
  });

export const writeImageBlobToClipboard = async (blob: Blob) => {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('clipboard-not-supported');
  }
  const item = new ClipboardItem({ [blob.type || 'image/png']: blob });
  await navigator.clipboard.write([item]);
};

export const toPoint = (x: number, y: number): Point => ({ x, y });
