import { BoardExportMode, ItemRect } from '../../consts/types';

const getAccentColor = () => {
  const root = getComputedStyle(document.documentElement);
  const accent = root.getPropertyValue('--theme-accent').trim();
  return accent || 'currentColor';
};

const wrapTextToLines = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number) => {
  const lines: string[] = [];
  let current = '';
  Array.from(text).forEach((ch) => {
    const test = current + ch;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
      return;
    }
    if (current) lines.push(current);
    current = ch;
  });
  if (current) lines.push(current);
  return lines;
};

const parseLineHeight = (cs: CSSStyleDeclaration, fontSize: number) => {
  const lh = cs.lineHeight;
  if (!lh || lh === 'normal') return Math.round(fontSize * 1.4);
  const n = parseFloat(lh);
  if (!Number.isNaN(n)) {
    if (String(lh).includes('px')) return Math.round(n);
    return Math.round(n * fontSize);
  }
  return Math.round(fontSize * 1.4);
};

const drawPathByD = (ctx: CanvasRenderingContext2D, d: string, dx: number, dy: number) => {
  const pts = d
    .trim()
    .split(/[ML]\s*/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((pt) => pt.split(/\s+/).map((v) => Number(v)));
  pts.forEach((xy, i) => {
    const px = dx + (xy[0] || 0);
    const py = dy + (xy[1] || 0);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
};

export const drawItemToCanvas = (
  ctx: CanvasRenderingContext2D,
  el: HTMLElement,
  rect: ItemRect,
) => {
  const dx = el.offsetLeft - (rect.left || 0);
  const dy = el.offsetTop - (rect.top || 0);
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const accent = getAccentColor();

  const img = el.querySelector('img');
  if (img instanceof HTMLImageElement && img.complete) {
    try {
      ctx.drawImage(img, dx, dy, w, h);
    } catch {
      /* drawImage failed for img element */
    }
    return;
  }

  if (el.classList.contains('shape')) {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (el.classList.contains('rect')) {
      ctx.strokeRect(dx, dy, w, h);
    } else if (el.classList.contains('circle')) {
      ctx.beginPath();
      ctx.ellipse(dx + w / 2, dy + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    return;
  }

  if (el.classList.contains('text-item')) {
    const textEl = el.querySelector('.text-content');
    if (!(textEl instanceof HTMLElement)) return;
    const text = (textEl.textContent || '').trim();
    if (!text) return;
    const cs = getComputedStyle(textEl);
    const fontSize = parseInt(cs.fontSize || '16', 10) || 16;
    const fontFamily = cs.fontFamily || 'system-ui';
    const fontWeight = cs.fontWeight || 'normal';
    const fontStyle = cs.fontStyle || 'normal';
    const lineHeight = parseLineHeight(cs, fontSize);
    ctx.fillStyle = cs.color || 'currentColor';
    ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
    ctx.textBaseline = 'top';
    const padL = 8;
    const padT = 6;
    const availW = Math.max(1, w - padL * 2);
    const paragraphs = text.replace(/\r/g, '').split(/\n/);
    let y = dy + padT;
    const x = dx + padL;
    paragraphs.forEach((p) => {
      const lines = wrapTextToLines(ctx, p, availW);
      lines.forEach((ln) => {
        ctx.fillText(ln, x, y);
        y += lineHeight;
      });
    });
    return;
  }

  if (el.classList.contains('doodle')) {
    const path = el.querySelector('path');
    const d = path?.getAttribute('d') || '';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    drawPathByD(ctx, d, dx, dy);
    ctx.stroke();
    return;
  }

  if (el.classList.contains('arrow')) {
    const paths = Array.from(el.querySelectorAll('path'));
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    paths.forEach((p) => {
      const d = p.getAttribute('d') || '';
      ctx.beginPath();
      drawPathByD(ctx, d, dx, dy);
      ctx.stroke();
    });
  }
};

export const composeCanvas = (
  items: HTMLElement[],
  board: HTMLElement,
  virtualBoard: { width: number; height: number },
  mode: BoardExportMode,
) => {
  if (!items.length) return null;
  let itemList = items.slice();
  if (mode === 'selected') {
    itemList = itemList.filter((el) => el.classList.contains('selected'));
    if (!itemList.length) return null;
  }

  if (mode === 'board') {
    const canvas = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.round(virtualBoard.width || board.clientWidth));
    const targetH = Math.max(1, Math.round(virtualBoard.height || board.clientHeight));
    canvas.width = Math.round(targetW * dpr);
    canvas.height = Math.round(targetH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const cs = getComputedStyle(board);
    if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      ctx.fillStyle = cs.backgroundColor;
      ctx.fillRect(0, 0, targetW, targetH);
    }
    itemList
      .sort(
        (a, b) =>
          parseInt(a.style.zIndex || '0', 10) - parseInt(b.style.zIndex || '0', 10),
      )
      .forEach((el) => drawItemToCanvas(ctx, el, { left: 0, top: 0, width: targetW, height: targetH }));
    return canvas;
  }

  let rect: ItemRect;
  if (mode === 'largest') {
    const largest = itemList.reduce<{ el: HTMLElement; area: number } | null>((best, el) => {
      const area = el.offsetWidth * el.offsetHeight;
      return !best || area > best.area ? { el, area } : best;
    }, null);
    if (!largest) return null;
    rect = {
      left: largest.el.offsetLeft,
      top: largest.el.offsetTop,
      width: largest.el.offsetWidth,
      height: largest.el.offsetHeight,
    };
  } else {
    const minLeft = Math.min(...itemList.map((el) => el.offsetLeft));
    const minTop = Math.min(...itemList.map((el) => el.offsetTop));
    const maxRight = Math.max(...itemList.map((el) => el.offsetLeft + el.offsetWidth));
    const maxBottom = Math.max(...itemList.map((el) => el.offsetTop + el.offsetHeight));
    rect = {
      left: minLeft,
      top: minTop,
      width: maxRight - minLeft,
      height: maxBottom - minTop,
    };
  }

  const canvas = document.createElement('canvas');
  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.max(1, Math.round(rect.width));
  const targetH = Math.max(1, Math.round(rect.height));
  canvas.width = Math.round(targetW * dpr);
  canvas.height = Math.round(targetH * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  itemList
    .sort(
      (a, b) =>
        parseInt(a.style.zIndex || '0', 10) - parseInt(b.style.zIndex || '0', 10),
    )
    .forEach((el) => drawItemToCanvas(ctx, el, rect));
  return canvas;
};
