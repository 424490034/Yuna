import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ItemRect, ShortcutMap, ToolType } from '../consts/types';
import { TOOL_ALIASES, TOOL_LABELS } from '../consts/tools';
import {
  MacMenuActionHandler,
  MacMenuItem,
  useContextMenu,
} from '../../../../../providers';
import { composeCanvas } from './utils/boardCanvas';
import {
  canvasToBlobAsync,
  clamp,
  createPath,
  createResizeHandles,
  createSvg,
  getContentPoint,
  isTextInputTarget,
  writeImageBlobToClipboard,
} from './utils/boardHelpers';
import {
  applyColorToWholeText,
  applyFontSizeToWholeText,
  applyStyleToRange,
  getSelectionState,
  getTextStyleFromSelection,
  SelectionState,
} from './utils/textSelection';

type UseCanvasBoardParams = {
  urls: string[];
  shortcuts: ShortcutMap;
  isCapturingShortcut: boolean;
};

// info 画布右键菜单动作
const CanvasMenuAction = {
  Move: 'canvas-menu-move',
  Brush: 'canvas-menu-brush',
  Arrow: 'canvas-menu-arrow',
  Ellipse: 'canvas-menu-ellipse',
  Rect: 'canvas-menu-rect',
  Text: 'canvas-menu-text',
  Undo: 'canvas-menu-undo',
  CopyPNG: 'canvas-menu-copy-png',
  Delete: 'canvas-menu-delete',
} as const;

// info 画布右键菜单配置
const CanvasMenuConfig = {
  width: 180,
  secwid: 180,
};

type InlineToolbarState = {
  visible: boolean;
  left: number;
  top: number;
  fontSize: number;
  color: string;
};

type HistoryAction =
  | { type: 'add'; el: HTMLElement }
  | { type: 'remove'; el: HTMLElement }
  | { type: 'removeGroup'; els: HTMLElement[] }
  | {
      type: 'move';
      els: HTMLElement[];
      from: { left: number; top: number }[];
      to: { left: number; top: number }[];
    }
  | {
      type: 'resize';
      el: HTMLElement;
      from: { left: number; top: number; width: number; height: number };
      to: { left: number; top: number; width: number; height: number };
    };

export const useCanvasBoard = ({
  urls,
  shortcuts,
  isCapturingShortcut,
}: UseCanvasBoardParams) => {
  const { showAt, hide } = useContextMenu();
  const boardRef = useRef<HTMLDivElement>(null);
  const boardContentRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<Set<HTMLElement>>(new Set());
  const zIndexRef = useRef(1);
  const currentToolRef = useRef<ToolType>('move');
  const selectedItemRef = useRef<HTMLElement | null>(null);
  const selectedGroupRef = useRef<HTMLElement[]>([]);
  const selectionStateRef = useRef<SelectionState | null>(null);
  const copiedItemsRef = useRef<HTMLElement[] | null>(null);
  const copiedImageRef = useRef<{
    src: string;
    naturalWidth: number;
    naturalHeight: number;
    width: number;
    height: number;
    left: number;
    top: number;
  } | null>(null);
  const historyRef = useRef<{
    history: HistoryAction[];
    redo: HistoryAction[];
  }>({
    history: [],
    redo: [],
  });
  const transformRef = useRef({ x: 0, y: 0, scale: 1 });
  const [statusText, setStatusText] = useState(
    '提示：可 Ctrl+V 直接粘贴图片，或拖拽文件到画板。',
  );
  const [currentTool, setCurrentTool] = useState<ToolType>('move');
  const [countText, setCountText] = useState('0 张图片');
  const [zoomText, setZoomText] = useState('缩放 100%');
  const [uiVisible, setUiVisible] = useState(true);
  const [launchDate, setLaunchDate] = useState('');
  const [boardSize, setBoardSize] = useState({
    width: Math.round(window.innerWidth),
    height: Math.round(window.innerHeight),
  });
  /** boardSize 最新值引用，避免 onCopyPNG 依赖 boardSize 对象引用导致回调重建 */
  const boardSizeRef = useRef(boardSize);
  boardSizeRef.current = boardSize;
  const [inlineToolbar, setInlineToolbar] = useState<InlineToolbarState>({
    visible: false,
    left: 0,
    top: 0,
    fontSize: 16,
    color: 'currentColor',
  });

  const updateCount = useCallback(() => {
    setCountText(`${itemsRef.current.size} 张图片`);
  }, []);

  const setStatus = useCallback((msg: string) => {
    setStatusText(msg);
  }, []);

  const updateZoomIndicator = useCallback(() => {
    const pct = Math.round(transformRef.current.scale * 100);
    setZoomText(`缩放 ${pct}%`);
  }, []);

  const updateBoardTransform = useCallback(() => {
    const boardContent = boardContentRef.current;
    if (!boardContent) return;
    const { x, y, scale } = transformRef.current;
    boardContent.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  }, []);

  const getRectFromPoints = useCallback(
    (
      start: { x: number; y: number },
      end: { x: number; y: number },
    ): ItemRect => {
      const left = Math.min(start.x, end.x);
      const top = Math.min(start.y, end.y);
      const width = Math.max(0, Math.abs(end.x - start.x));
      const height = Math.max(0, Math.abs(end.y - start.y));
      return { left, top, width, height };
    },
    [],
  );

  const getItemsInRect = useCallback((rect: ItemRect) => {
    return Array.from(itemsRef.current).filter((el) => {
      const left = el.offsetLeft;
      const top = el.offsetTop;
      const right = left + el.offsetWidth;
      const bottom = top + el.offsetHeight;
      const rectRight = rect.left + rect.width;
      const rectBottom = rect.top + rect.height;
      return (
        left <= rectRight &&
        right >= rect.left &&
        top <= rectBottom &&
        bottom >= rect.top
      );
    });
  }, []);

  const clearSelection = useCallback(() => {
    itemsRef.current.forEach((it) => it.classList.remove('selected'));
    selectedItemRef.current = null;
    selectedGroupRef.current = [];
    setInlineToolbar((prev) => ({ ...prev, visible: false }));
  }, []);

  const selectItem = useCallback(
    (item: HTMLElement) => {
      clearSelection();
      item.classList.add('selected');
      selectedItemRef.current = item;
      selectedGroupRef.current = [];
    },
    [clearSelection],
  );

  const setGroupSelection = useCallback(
    (items: HTMLElement[]) => {
      clearSelection();
      items.forEach((it) => it.classList.add('selected'));
      selectedGroupRef.current = items;
      selectedItemRef.current = items[0] || null;
    },
    [clearSelection],
  );

  const applyTextToolbarState = useCallback(() => {
    const selected = selectedItemRef.current;
    if (!selected || !selected.classList.contains('text-item')) {
      setInlineToolbar((prev) => ({ ...prev, visible: false }));
      return;
    }
    const textEl = selected.querySelector('.text-content');
    if (!(textEl instanceof HTMLElement)) return;
    const selectionState = selectionStateRef.current;
    const { fontSize, color } = getTextStyleFromSelection(
      textEl,
      selectionState,
    );
    const rect = selected.getBoundingClientRect();
    setInlineToolbar({
      visible: true,
      left: Math.round(rect.left),
      top: Math.round(rect.bottom + 30),
      fontSize,
      color,
    });
  }, []);

  const applySelectionFromRect = useCallback(
    (rect: ItemRect, keepExisting: boolean) => {
      const selectedByRect = getItemsInRect(rect);
      const existing = keepExisting
        ? Array.from(itemsRef.current).filter((el) =>
            el.classList.contains('selected'),
          )
        : [];
      const merged = Array.from(new Set([...existing, ...selectedByRect]));
      if (!keepExisting) {
        itemsRef.current.forEach((el) => el.classList.remove('selected'));
      }
      selectedByRect.forEach((el) => el.classList.add('selected'));
      selectedGroupRef.current = merged;
      selectedItemRef.current = merged[0] || null;
      applyTextToolbarState();
    },
    [applyTextToolbarState, getItemsInRect],
  );

  const updateTextSelectionState = useCallback(() => {
    const selected = selectedItemRef.current;
    selectionStateRef.current = getSelectionState(selected);
    applyTextToolbarState();
  }, [applyTextToolbarState]);

  const pushHistory = useCallback((action: HistoryAction) => {
    historyRef.current.history.push(action);
    historyRef.current.redo = [];
  }, []);

  const undoAction = useCallback(() => {
    const last = historyRef.current.history.pop();
    if (!last) {
      setStatus('无可撤销操作');
      return;
    }
    if (last.type === 'add') {
      if (itemsRef.current.has(last.el)) itemsRef.current.delete(last.el);
      last.el.remove();
    } else if (last.type === 'remove') {
      boardContentRef.current?.appendChild(last.el);
      itemsRef.current.add(last.el);
    } else if (last.type === 'removeGroup') {
      last.els.forEach((el) => {
        boardContentRef.current?.appendChild(el);
        itemsRef.current.add(el);
      });
    } else if (last.type === 'move') {
      last.els.forEach((el, i) => {
        el.style.left = `${last.from[i].left}px`;
        el.style.top = `${last.from[i].top}px`;
      });
    } else if (last.type === 'resize') {
      const f = last.from;
      last.el.style.left = `${f.left}px`;
      last.el.style.top = `${f.top}px`;
      last.el.style.width = `${f.width}px`;
      last.el.style.height = `${f.height}px`;
    }
    historyRef.current.redo.push(last);
    updateCount();
    setStatus('已撤销');
  }, [setStatus, updateCount]);

  const redoAction = useCallback(() => {
    const act = historyRef.current.redo.pop();
    if (!act) {
      setStatus('无可重做操作');
      return;
    }
    if (act.type === 'add') {
      boardContentRef.current?.appendChild(act.el);
      itemsRef.current.add(act.el);
    } else if (act.type === 'remove') {
      if (itemsRef.current.has(act.el)) itemsRef.current.delete(act.el);
      act.el.remove();
    } else if (act.type === 'removeGroup') {
      act.els.forEach((el) => {
        if (itemsRef.current.has(el)) itemsRef.current.delete(el);
        el.remove();
      });
    } else if (act.type === 'move') {
      act.els.forEach((el, i) => {
        el.style.left = `${act.to[i].left}px`;
        el.style.top = `${act.to[i].top}px`;
      });
    } else if (act.type === 'resize') {
      const t = act.to;
      act.el.style.left = `${t.left}px`;
      act.el.style.top = `${t.top}px`;
      act.el.style.width = `${t.width}px`;
      act.el.style.height = `${t.height}px`;
    }
    historyRef.current.history.push(act);
    updateCount();
    setStatus('已重做');
  }, [setStatus, updateCount]);

  const createItemBase = useCallback(() => {
    const item = document.createElement('div');
    item.className = 'item';
    item.style.zIndex = String(++zIndexRef.current);
    createResizeHandles(item);
    return item;
  }, []);

  const bindItemInteraction = useCallback(
    (item: HTMLElement) => {
      const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0) return;
        const target = e.target as HTMLElement;
        if (isTextInputTarget(target)) return;
        const handle = target.closest('.handle') as HTMLElement | null;
        if (handle) {
          e.preventDefault();
          const dir = handle.getAttribute('data-dir') || 'se';
          const start = {
            left: item.offsetLeft,
            top: item.offsetTop,
            width: item.offsetWidth,
            height: item.offsetHeight,
          };
          const startPoint = { x: e.clientX, y: e.clientY };
          const onMove = (ev: PointerEvent) => {
            const dx = ev.clientX - startPoint.x;
            const dy = ev.clientY - startPoint.y;
            const next = { ...start };
            if (dir.includes('e')) next.width = Math.max(20, start.width + dx);
            if (dir.includes('s'))
              next.height = Math.max(20, start.height + dy);
            if (dir.includes('w')) {
              next.width = Math.max(20, start.width - dx);
              next.left = start.left + dx;
            }
            if (dir.includes('n')) {
              next.height = Math.max(20, start.height - dy);
              next.top = start.top + dy;
            }
            item.style.left = `${next.left}px`;
            item.style.top = `${next.top}px`;
            item.style.width = `${next.width}px`;
            item.style.height = `${next.height}px`;
          };
          const onUp = (_ev: PointerEvent) => {
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            const end = {
              left: item.offsetLeft,
              top: item.offsetTop,
              width: item.offsetWidth,
              height: item.offsetHeight,
            };
            pushHistory({ type: 'resize', el: item, from: start, to: end });
          };
          document.addEventListener('pointermove', onMove);
          document.addEventListener('pointerup', onUp);
          return;
        }
        if (
          currentToolRef.current !== 'move' &&
          currentToolRef.current !== 'text'
        ) {
          return;
        }
        e.preventDefault();
        if (e.shiftKey) {
          item.classList.toggle('selected');
          const selected = Array.from(itemsRef.current).filter((it) =>
            it.classList.contains('selected'),
          );
          if (selected.length) setGroupSelection(selected);
        } else {
          selectItem(item);
        }
        const startPoint = { x: e.clientX, y: e.clientY };
        const targets = selectedGroupRef.current.length
          ? selectedGroupRef.current
          : [item];
        const from = targets.map((el) => ({
          left: el.offsetLeft,
          top: el.offsetTop,
        }));
        const onMove = (ev: PointerEvent) => {
          const dx = ev.clientX - startPoint.x;
          const dy = ev.clientY - startPoint.y;
          targets.forEach((el, i) => {
            el.style.left = `${from[i].left + dx}px`;
            el.style.top = `${from[i].top + dy}px`;
          });
        };
        const onUp = () => {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          const to = targets.map((el) => ({
            left: el.offsetLeft,
            top: el.offsetTop,
          }));
          pushHistory({ type: 'move', els: targets, from, to });
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
      };
      item.addEventListener('pointerdown', onPointerDown);
    },
    [pushHistory, selectItem, setGroupSelection],
  );

  const createImageItem = useCallback(
    (src: string, naturalWidth: number, naturalHeight: number) => {
      const board = boardRef.current;
      const boardContent = boardContentRef.current;
      if (!board || !boardContent) return null;
      const item = createItemBase();
      const img = new Image();
      img.src = src;
      const viewW = Math.max(1, board.clientWidth);
      const viewH = Math.max(1, board.clientHeight);
      const maxCssW = viewW / Math.max(0.0001, transformRef.current.scale);
      const maxCssH = viewH / Math.max(0.0001, transformRef.current.scale);
      const fitScale = Math.min(
        1,
        maxCssW / naturalWidth,
        maxCssH / naturalHeight,
      );
      const w = Math.max(60, Math.round(naturalWidth * fitScale));
      const h = Math.max(60, Math.round(naturalHeight * fitScale));
      item.style.width = `${w}px`;
      item.style.height = `${h}px`;
      item.style.left = `${Math.round((board.clientWidth - w) / 2 - transformRef.current.x)}px`;
      item.style.top = `${Math.round((board.clientHeight - h) / 2 - transformRef.current.y)}px`;
      item.appendChild(img);
      boardContent.appendChild(item);
      itemsRef.current.add(item);
      bindItemInteraction(item);
      selectItem(item);
      updateCount();
      return item;
    },
    [bindItemInteraction, createItemBase, selectItem, updateCount],
  );

  const createShapeItem = useCallback(
    (
      type: 'rect' | 'circle',
      rect: { left: number; top: number; width: number; height: number },
    ) => {
      const boardContent = boardContentRef.current;
      if (!boardContent) return null;
      const item = createItemBase();
      item.classList.add('shape', type);
      item.style.left = `${rect.left}px`;
      item.style.top = `${rect.top}px`;
      item.style.width = `${rect.width}px`;
      item.style.height = `${rect.height}px`;
      boardContent.appendChild(item);
      itemsRef.current.add(item);
      bindItemInteraction(item);
      updateCount();
      return item;
    },
    [bindItemInteraction, createItemBase, updateCount],
  );

  const createTextItem = useCallback(
    (left: number, top: number) => {
      const boardContent = boardContentRef.current;
      if (!boardContent) return null;
      const item = createItemBase();
      item.classList.add('text-item');
      item.style.color = 'var(--theme-text-primary)';
      const text = document.createElement('div');
      text.className = 'text-content';
      text.contentEditable = 'true';
      text.spellcheck = false;
      text.innerText = '双击编辑文字';
      text.addEventListener('focus', () => {
        selectItem(item);
        applyTextToolbarState();
      });
      text.addEventListener('input', () => {
        selectItem(item);
        applyTextToolbarState();
      });
      text.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        selectItem(item);
        applyTextToolbarState();
      });
      item.appendChild(text);
      item.style.left = `${left}px`;
      item.style.top = `${top}px`;
      item.style.width = '200px';
      item.style.height = '60px';
      boardContent.appendChild(item);
      itemsRef.current.add(item);
      bindItemInteraction(item);
      selectItem(item);
      applyTextToolbarState();
      updateCount();
      text.focus();
      return item;
    },
    [
      applyTextToolbarState,
      bindItemInteraction,
      createItemBase,
      selectItem,
      updateCount,
    ],
  );

  const createDoodleItem = useCallback(
    (points: { x: number; y: number }[]) => {
      if (points.length < 2) return null;
      const boardContent = boardContentRef.current;
      if (!boardContent) return null;
      const item = createItemBase();
      item.classList.add('doodle');
      const minX = Math.min(...points.map((p) => p.x));
      const minY = Math.min(...points.map((p) => p.y));
      const maxX = Math.max(...points.map((p) => p.x));
      const maxY = Math.max(...points.map((p) => p.y));
      const width = Math.max(1, maxX - minX);
      const height = Math.max(1, maxY - minY);
      const d = points
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x - minX} ${p.y - minY}`)
        .join(' ');
      const svg = createSvg(width, height);
      const path = createPath(d);
      svg.appendChild(path);
      item.appendChild(svg);
      item.style.left = `${minX}px`;
      item.style.top = `${minY}px`;
      item.style.width = `${width}px`;
      item.style.height = `${height}px`;
      boardContent.appendChild(item);
      itemsRef.current.add(item);
      bindItemInteraction(item);
      updateCount();
      return item;
    },
    [bindItemInteraction, createItemBase, updateCount],
  );

  type DoodlePreview = {
    item: HTMLElement;
    svg: SVGSVGElement;
    path: SVGPathElement;
  };

  const createDoodlePreviewItem = useCallback(
    (points: { x: number; y: number }[]) => {
      if (points.length < 2) return null;
      const boardContent = boardContentRef.current;
      if (!boardContent) return null;
      const item = createItemBase();
      item.classList.add('doodle');
      const svg = createSvg(1, 1);
      const path = createPath('M 0 0');
      svg.appendChild(path);
      item.appendChild(svg);
      boardContent.appendChild(item);
      itemsRef.current.add(item);
      bindItemInteraction(item);
      updateCount();
      return { item, svg, path };
    },
    [bindItemInteraction, createItemBase, updateCount],
  );

  const updateDoodlePreviewItem = useCallback(
    (preview: DoodlePreview, points: { x: number; y: number }[]) => {
      if (points.length < 2) return;
      const minX = Math.min(...points.map((p) => p.x));
      const minY = Math.min(...points.map((p) => p.y));
      const maxX = Math.max(...points.map((p) => p.x));
      const maxY = Math.max(...points.map((p) => p.y));
      const width = Math.max(1, maxX - minX);
      const height = Math.max(1, maxY - minY);
      const d = points
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x - minX} ${p.y - minY}`)
        .join(' ');
      preview.svg.setAttribute('width', String(width));
      preview.svg.setAttribute('height', String(height));
      preview.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      preview.path.setAttribute('d', d);
      preview.item.style.left = `${minX}px`;
      preview.item.style.top = `${minY}px`;
      preview.item.style.width = `${width}px`;
      preview.item.style.height = `${height}px`;
    },
    [],
  );

  type ArrowPreview = {
    item: HTMLElement;
    svg: SVGSVGElement;
    linePath: SVGPathElement;
    headPath: SVGPathElement;
  };

  const createArrowPreviewItem = useCallback(() => {
    const boardContent = boardContentRef.current;
    if (!boardContent) return null;
    const item = createItemBase();
    item.classList.add('arrow');
    const svg = createSvg(1, 1);
    const linePath = createPath('M 0 0 L 1 1');
    const headPath = createPath('M 0 0 L 1 1 L 1 0');
    svg.appendChild(linePath);
    svg.appendChild(headPath);
    item.appendChild(svg);
    boardContent.appendChild(item);
    itemsRef.current.add(item);
    bindItemInteraction(item);
    updateCount();
    return { item, svg, linePath, headPath };
  }, [bindItemInteraction, createItemBase, updateCount]);

  const updateArrowPreviewItem = useCallback(
    (
      preview: ArrowPreview,
      start: { x: number; y: number },
      end: { x: number; y: number },
    ) => {
      const left = Math.min(start.x, end.x);
      const top = Math.min(start.y, end.y);
      const width = Math.max(1, Math.abs(end.x - start.x));
      const height = Math.max(1, Math.abs(end.y - start.y));
      const sx = start.x - left;
      const sy = start.y - top;
      const ex = end.x - left;
      const ey = end.y - top;
      const angle = Math.atan2(ey - sy, ex - sx);
      const arrowLen = 12;
      const arrowAngle = Math.PI / 7;
      const ax1 = ex - arrowLen * Math.cos(angle - arrowAngle);
      const ay1 = ey - arrowLen * Math.sin(angle - arrowAngle);
      const ax2 = ex - arrowLen * Math.cos(angle + arrowAngle);
      const ay2 = ey - arrowLen * Math.sin(angle + arrowAngle);
      preview.svg.setAttribute('width', String(width));
      preview.svg.setAttribute('height', String(height));
      preview.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      preview.linePath.setAttribute('d', `M ${sx} ${sy} L ${ex} ${ey}`);
      preview.headPath.setAttribute(
        'd',
        `M ${ax1} ${ay1} L ${ex} ${ey} L ${ax2} ${ay2}`,
      );
      preview.item.style.left = `${left}px`;
      preview.item.style.top = `${top}px`;
      preview.item.style.width = `${width}px`;
      preview.item.style.height = `${height}px`;
    },
    [],
  );

  const createArrowItem = useCallback(
    (start: { x: number; y: number }, end: { x: number; y: number }) => {
      const boardContent = boardContentRef.current;
      if (!boardContent) return null;
      const item = createItemBase();
      item.classList.add('arrow');
      const left = Math.min(start.x, end.x);
      const top = Math.min(start.y, end.y);
      const width = Math.max(1, Math.abs(end.x - start.x));
      const height = Math.max(1, Math.abs(end.y - start.y));
      const sx = start.x - left;
      const sy = start.y - top;
      const ex = end.x - left;
      const ey = end.y - top;
      const angle = Math.atan2(ey - sy, ex - sx);
      const arrowLen = 12;
      const arrowAngle = Math.PI / 7;
      const ax1 = ex - arrowLen * Math.cos(angle - arrowAngle);
      const ay1 = ey - arrowLen * Math.sin(angle - arrowAngle);
      const ax2 = ex - arrowLen * Math.cos(angle + arrowAngle);
      const ay2 = ey - arrowLen * Math.sin(angle + arrowAngle);
      const svg = createSvg(width, height);
      const linePath = createPath(`M ${sx} ${sy} L ${ex} ${ey}`);
      const headPath = createPath(
        `M ${ax1} ${ay1} L ${ex} ${ey} L ${ax2} ${ay2}`,
      );
      svg.appendChild(linePath);
      svg.appendChild(headPath);
      item.appendChild(svg);
      item.style.left = `${left}px`;
      item.style.top = `${top}px`;
      item.style.width = `${width}px`;
      item.style.height = `${height}px`;
      boardContent.appendChild(item);
      itemsRef.current.add(item);
      bindItemInteraction(item);
      updateCount();
      return item;
    },
    [bindItemInteraction, createItemBase, updateCount],
  );

  const addImageFromFile = useCallback(
    (file: File) =>
      new Promise<HTMLElement | null>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          const img = new Image();
          img.onload = () => {
            const item = createImageItem(
              dataUrl,
              img.naturalWidth,
              img.naturalHeight,
            );
            setStatus(
              `已导入：${file.name} (${Math.round(file.size / 1024)} KB)`,
            );
            resolve(item);
          };
          img.onerror = (e) => {
            reject(e);
          };
          img.src = dataUrl;
        };
        reader.onerror = (e) => reject(e);
        reader.readAsDataURL(file);
      }),
    [createImageItem, setStatus],
  );

  /** 复制画板内容为 PNG 到剪贴板，使用 boardSizeRef 读取最新值避免依赖 boardSize */
  const onCopyPNG = useCallback(async () => {
    const board = boardRef.current;
    if (!board) return;
    const items = Array.from(itemsRef.current);
    if (!items.length) {
      setStatus('画板为空，无法复制');
      return;
    }
    try {
      const canvas = composeCanvas(items, board, boardSizeRef.current, 'content');
      if (!canvas) return;
      const blob = await canvasToBlobAsync(canvas, 'image/png');
      await writeImageBlobToClipboard(blob);
      setStatus('已写入剪贴板');
    } catch {
      setStatus('写入剪贴板失败');
    }
  }, [setStatus]);

  const onClearBoard = useCallback(() => {
    itemsRef.current.forEach((item) => item.remove());
    itemsRef.current.clear();
    updateCount();
    setStatus('画板已清空');
  }, [setStatus, updateCount]);

  const onResetZoom = useCallback(() => {
    transformRef.current = { x: 0, y: 0, scale: 1 };
    updateBoardTransform();
    updateZoomIndicator();
    setStatus('已重置缩放为 100%');
  }, [setStatus, updateBoardTransform, updateZoomIndicator]);

  const setTool = useCallback(
    (tool: ToolType | string) => {
      const mapped = TOOL_ALIASES[tool] || tool;
      const next = mapped as ToolType;
      currentToolRef.current = next;
      setCurrentTool(next);
      setStatus(`工具：${TOOL_LABELS[next] || next}`);
      applyTextToolbarState();
    },
    [applyTextToolbarState, setCurrentTool, setStatus],
  );

  /** 已加载 URL 集合，用于去重避免重复加载同一图片 */
  const loadedUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const kaomoji = [
      '(＾▽＾)',
      '(•‿•)',
      '(￣▽￣)',
      '(o^▽^o)',
      '(๑˃ᴗ˂)ﻭ',
      '( ´ ▽ ` )ﾉ',
    ];
    const k = kaomoji[Math.floor(Math.random() * kaomoji.length)];
    setLaunchDate(`上线日期: ${yyyy}-${mm}-${dd} ${k}`);
  }, []);

  /** 加载 urls 中的图片，使用 loadedUrlsRef 去重避免重复加载 */
  useEffect(() => {
    const board = boardRef.current;
    const boardContent = boardContentRef.current;
    if (!board || !boardContent) return;
    updateBoardTransform();
    updateZoomIndicator();
    urls.forEach((url) => {
      /** 跳过已加载的 URL，避免重复创建图片元素 */
      if (loadedUrlsRef.current.has(url)) return;
      loadedUrlsRef.current.add(url);
      const img = new Image();
      img.onload = () =>
        createImageItem(url, img.naturalWidth, img.naturalHeight);
      img.src = url;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urls]);

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const rect = board.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const { x, y, scale } = transformRef.current;
      const nextScale = clamp(scale * factor, 0.25, 4);
      const cx = (px - x) / scale;
      const cy = (py - y) / scale;
      transformRef.current.scale = nextScale;
      transformRef.current.x = px - nextScale * cx;
      transformRef.current.y = py - nextScale * cy;
      updateBoardTransform();
      updateZoomIndicator();
    };
    board.addEventListener('wheel', onWheel, { passive: false });
    return () => board.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onSelectionChange = () => updateTextSelectionState();
    document.addEventListener('selectionchange', onSelectionChange);
    return () =>
      document.removeEventListener('selectionchange', onSelectionChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isCapturingShortcut) return;
      if (isTextInputTarget(e.target)) return;
      const key = String(e.key || '').toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      if (ctrlOrMeta && !e.shiftKey && key === 'z') {
        e.preventDefault();
        undoAction();
        return;
      }
      if (
        (ctrlOrMeta && key === 'y') ||
        (ctrlOrMeta && e.shiftKey && key === 'z')
      ) {
        e.preventDefault();
        redoAction();
        return;
      }
      if (ctrlOrMeta && !e.shiftKey && key === 'c') {
        const groupNow = Array.from(itemsRef.current).filter((it) =>
          it.classList.contains('selected'),
        );
        if (!groupNow.length) {
          setStatus('请先选中对象');
          return;
        }
        e.preventDefault();
        if (groupNow.length === 1) {
          const only = groupNow[0];
          const imgEl = only.querySelector('img');
          if (imgEl instanceof HTMLImageElement) {
            copiedImageRef.current = {
              src: imgEl.src,
              naturalWidth: imgEl.naturalWidth || only.offsetWidth,
              naturalHeight: imgEl.naturalHeight || only.offsetHeight,
              width: only.offsetWidth,
              height: only.offsetHeight,
              left: only.offsetLeft,
              top: only.offsetTop,
            };
          } else {
            copiedImageRef.current = null;
          }
        } else {
          copiedImageRef.current = null;
        }
        copiedItemsRef.current = groupNow.slice();
        setStatus(`已复制 ${groupNow.length} 个对象`);
        return;
      }
      if (ctrlOrMeta && !e.shiftKey && key === 'v') {
        if (copiedItemsRef.current && copiedItemsRef.current.length) {
          e.preventDefault();
          const clones: HTMLElement[] = [];
          copiedItemsRef.current.forEach((srcEl) => {
            const clone = srcEl.cloneNode(true) as HTMLElement;
            clone.classList.remove('selected');
            clone.style.left = `${(srcEl.offsetLeft || 0) + 12}px`;
            clone.style.top = `${(srcEl.offsetTop || 0) + 12}px`;
            clone.style.zIndex = String(++zIndexRef.current);
            boardContentRef.current?.appendChild(clone);
            itemsRef.current.add(clone);
            bindItemInteraction(clone);
            clones.push(clone);
            pushHistory({ type: 'add', el: clone });
          });
          if (clones.length > 1) setGroupSelection(clones);
          else if (clones.length === 1) selectItem(clones[0]);
          setStatus(`已粘贴 ${clones.length} 个对象`);
          return;
        }
        if (copiedImageRef.current) {
          e.preventDefault();
          const item = createImageItem(
            copiedImageRef.current.src,
            copiedImageRef.current.naturalWidth,
            copiedImageRef.current.naturalHeight,
          );
          if (!item) return;
          item.style.width = `${copiedImageRef.current.width}px`;
          item.style.height = `${copiedImageRef.current.height}px`;
          item.style.left = `${copiedImageRef.current.left + 12}px`;
          item.style.top = `${copiedImageRef.current.top + 12}px`;
          selectItem(item);
          pushHistory({ type: 'add', el: item });
          setStatus('已粘贴复制图片');
        }
        return;
      }
      if (!ctrlOrMeta && (key === 'delete' || key === 'backspace')) {
        e.preventDefault();
        const group = Array.from(itemsRef.current).filter((it) =>
          it.classList.contains('selected'),
        );
        if (group.length > 1) {
          const els = group.slice();
          els.forEach((el) => {
            el.remove();
            itemsRef.current.delete(el);
          });
          pushHistory({ type: 'removeGroup', els });
          clearSelection();
          updateCount();
          setStatus(`已删除 ${els.length} 个选中对象`);
          return;
        }
        if (
          selectedItemRef.current &&
          itemsRef.current.has(selectedItemRef.current)
        ) {
          const el = selectedItemRef.current;
          el.remove();
          itemsRef.current.delete(el);
          pushHistory({ type: 'remove', el });
          selectedItemRef.current = null;
          updateCount();
          setStatus('已删除选中对象');
        }
      }
      const toolOrder: { tool: ToolType; key: keyof ShortcutMap }[] = [
        { tool: 'doodle', key: 'brush' },
        { tool: 'arrow', key: 'arrow' },
        { tool: 'circle', key: 'ellipse' },
        { tool: 'rect', key: 'rect' },
        { tool: 'text', key: 'text' },
      ];
      toolOrder.forEach(({ tool, key: shortcutKey }) => {
        const sc = shortcuts[shortcutKey];
        if (
          sc &&
          !!sc.ctrl === !!e.ctrlKey &&
          !!sc.alt === !!e.altKey &&
          !!sc.shift === !!e.shiftKey &&
          String(sc.key || '').toLowerCase() === key
        ) {
          e.preventDefault();
          setTool(tool);
        }
      });
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortcuts, isCapturingShortcut]);

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const onPaste = async (e: ClipboardEvent) => {
      const itemsList = Array.from(e.clipboardData?.items || []);
      const imgItems = itemsList.filter(
        (it) => it.type && it.type.startsWith('image/'),
      );
      if (!imgItems.length) return;
      for (const it of imgItems) {
        const file = it.getAsFile();
        if (file) await addImageFromFile(file);
      }
      setStatus(`已粘贴 ${imgItems.length} 张图片`);
    };
    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files || []);
      for (const f of files) {
        if (f.type.startsWith('image/')) await addImageFromFile(f);
      }
    };
    const onDragOver = (e: DragEvent) => e.preventDefault();
    board.addEventListener('drop', onDrop);
    board.addEventListener('dragover', onDragOver);
    document.addEventListener('paste', onPaste);
    return () => {
      board.removeEventListener('drop', onDrop);
      board.removeEventListener('dragover', onDragOver);
      document.removeEventListener('paste', onPaste);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // info 删除画布选中对象
  const deleteSelectedItems = useCallback(() => {
    const selected = Array.from(itemsRef.current).filter((el) =>
      el.classList.contains('selected'),
    );
    if (selected.length > 1) {
      selected.forEach((el) => {
        el.remove();
        itemsRef.current.delete(el);
      });
      pushHistory({ type: 'removeGroup', els: selected });
    } else if (
      selectedItemRef.current &&
      itemsRef.current.has(selectedItemRef.current)
    ) {
      const el = selectedItemRef.current;
      el.remove();
      itemsRef.current.delete(el);
      pushHistory({ type: 'remove', el });
    }
    updateCount();
    clearSelection();
  }, [clearSelection, pushHistory, updateCount]);

  // info 画布右键菜单项
  const canvasMenuItems = useMemo<MacMenuItem[]>(
    () => [
      {
        label: '拖动',
        action: CanvasMenuAction.Move,
        checked: currentTool === 'move',
      },
      {
        label: '画笔',
        action: CanvasMenuAction.Brush,
        checked: currentTool === 'doodle',
      },
      {
        label: '箭头',
        action: CanvasMenuAction.Arrow,
        checked: currentTool === 'arrow',
      },
      {
        label: '椭圆',
        action: CanvasMenuAction.Ellipse,
        checked: currentTool === 'circle',
      },
      {
        label: '画框',
        action: CanvasMenuAction.Rect,
        checked: currentTool === 'rect',
      },
      {
        label: '文字',
        action: CanvasMenuAction.Text,
        checked: currentTool === 'text',
      },
      { label: '', type: 'hr' },
      { label: '撤销', action: CanvasMenuAction.Undo },
      { label: '写入剪贴板', action: CanvasMenuAction.CopyPNG },
      { label: '删除', action: CanvasMenuAction.Delete },
    ],
    [currentTool],
  );

  // info 处理画布右键菜单动作
  const handleCanvasMenuAction = useCallback<MacMenuActionHandler>(
    async (item) => {
      if (item.action === CanvasMenuAction.Move) setTool('move');
      else if (item.action === CanvasMenuAction.Brush) setTool('doodle');
      else if (item.action === CanvasMenuAction.Arrow) setTool('arrow');
      else if (item.action === CanvasMenuAction.Ellipse) setTool('circle');
      else if (item.action === CanvasMenuAction.Rect) setTool('rect');
      else if (item.action === CanvasMenuAction.Text) setTool('text');
      else if (item.action === CanvasMenuAction.Undo) undoAction();
      else if (item.action === CanvasMenuAction.CopyPNG) await onCopyPNG();
      else if (item.action === CanvasMenuAction.Delete) deleteSelectedItems();
      else return 'ignore';

      return 'handled';
    },
    [deleteSelectedItems, onCopyPNG, setTool, undoAction],
  );

  // info 画布右键菜单最新参数
  const canvasContextMenuRef = useRef({
    canvasMenuItems,
    handleCanvasMenuAction,
    hide,
    selectItem,
    showAt,
  });
  canvasContextMenuRef.current = {
    canvasMenuItems,
    handleCanvasMenuAction,
    hide,
    selectItem,
    showAt,
  };

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const target = (e.target as HTMLElement | null)?.closest('.item');
      const latest = canvasContextMenuRef.current;
      if (!(target instanceof HTMLElement)) {
        latest.hide();
        return;
      }
      latest.selectItem(target);
      latest.showAt(
        { x: e.clientX, y: e.clientY, button: 'right' },
        latest.canvasMenuItems,
        CanvasMenuConfig,
        latest.handleCanvasMenuAction,
      );
    };
    board.addEventListener('contextmenu', onContextMenu);
    return () => board.removeEventListener('contextmenu', onContextMenu);
  }, []);

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target && isTextInputTarget(target)) return;
      const tool = currentToolRef.current;
      const targetItem = target?.closest('.item');
      const active = document.activeElement;
      const activeTextItem =
        active instanceof HTMLElement && isTextInputTarget(active)
          ? active.closest('.text-item')
          : null;
      if (!targetItem && (tool === 'text' || activeTextItem)) {
        const start = getContentPoint(
          board,
          e,
          transformRef.current.x,
          transformRef.current.y,
          transformRef.current.scale,
        );
        const item = createTextItem(start.x, start.y);
        if (item) pushHistory({ type: 'add', el: item });
        return;
      }
      e.preventDefault();
      if (tool === 'move') {
        if (targetItem) return;
        const boardContent = boardContentRef.current;
        if (!boardContent) return;
        const keepExisting = e.shiftKey;
        if (!keepExisting) clearSelection();
        const start = getContentPoint(
          board,
          e,
          transformRef.current.x,
          transformRef.current.y,
          transformRef.current.scale,
        );
        const rectEl = document.createElement('div');
        rectEl.className = 'canvas-selection-rect';
        boardContent.appendChild(rectEl);
        const onMove = (ev: PointerEvent) => {
          const p = getContentPoint(
            board,
            ev,
            transformRef.current.x,
            transformRef.current.y,
            transformRef.current.scale,
          );
          const rect = getRectFromPoints(start, p);
          rectEl.style.left = `${rect.left}px`;
          rectEl.style.top = `${rect.top}px`;
          rectEl.style.width = `${rect.width}px`;
          rectEl.style.height = `${rect.height}px`;
        };
        const onUp = (ev: PointerEvent) => {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          rectEl.remove();
          const endPoint = getContentPoint(
            board,
            ev,
            transformRef.current.x,
            transformRef.current.y,
            transformRef.current.scale,
          );
          const rect = getRectFromPoints(start, endPoint);
          if (rect.width > 0 || rect.height > 0) {
            applySelectionFromRect(rect, keepExisting);
          }
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        return;
      }
      const start = getContentPoint(
        board,
        e,
        transformRef.current.x,
        transformRef.current.y,
        transformRef.current.scale,
      );
      if (tool === 'rect' || tool === 'circle') {
        const onMove = (ev: PointerEvent) => {
          const p = getContentPoint(
            board,
            ev,
            transformRef.current.x,
            transformRef.current.y,
            transformRef.current.scale,
          );
          const left = Math.min(start.x, p.x);
          const top = Math.min(start.y, p.y);
          const width = Math.max(20, Math.abs(p.x - start.x));
          const height = Math.max(20, Math.abs(p.y - start.y));
          setStatus(`绘制中：${TOOL_LABELS[tool]}`);
          if (!targetItem) hide();
          const tempHolder = onMove as unknown as { temp?: HTMLElement };
          const temp = tempHolder.temp;
          if (temp) {
            temp.style.left = `${left}px`;
            temp.style.top = `${top}px`;
            temp.style.width = `${width}px`;
            temp.style.height = `${height}px`;
            return;
          }
          const next = createShapeItem(tool === 'rect' ? 'rect' : 'circle', {
            left,
            top,
            width,
            height,
          });
          if (next) tempHolder.temp = next;
        };
        const onUp = () => {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          const temp = (onMove as unknown as { temp?: HTMLElement }).temp;
          if (temp) pushHistory({ type: 'add', el: temp });
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
      }
      if (tool === 'text') {
        const item = createTextItem(start.x, start.y);
        if (item) pushHistory({ type: 'add', el: item });
      }
      if (tool === 'doodle') {
        const points = [{ x: start.x, y: start.y }];
        let preview: DoodlePreview | null = null;
        const onMove = (ev: PointerEvent) => {
          const p = getContentPoint(
            board,
            ev,
            transformRef.current.x,
            transformRef.current.y,
            transformRef.current.scale,
          );
          points.push({ x: p.x, y: p.y });
          if (!preview) {
            preview = createDoodlePreviewItem(points);
          }
          if (preview) {
            updateDoodlePreviewItem(preview, points);
          }
        };
        const onUp = () => {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          if (preview) {
            pushHistory({ type: 'add', el: preview.item });
            return;
          }
          const item = createDoodleItem(points);
          if (item) pushHistory({ type: 'add', el: item });
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
      }
      if (tool === 'arrow') {
        let preview: ArrowPreview | null = null;
        const onMove = (ev: PointerEvent) => {
          const p = getContentPoint(
            board,
            ev,
            transformRef.current.x,
            transformRef.current.y,
            transformRef.current.scale,
          );
          if (!preview) {
            preview = createArrowPreviewItem();
          }
          if (preview) {
            updateArrowPreviewItem(preview, start, p);
          }
          (onMove as unknown as { end?: { x: number; y: number } }).end = p;
        };
        const onUp = () => {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          if (preview) {
            pushHistory({ type: 'add', el: preview.item });
            return;
          }
          const end =
            (onMove as unknown as { end?: { x: number; y: number } }).end ||
            start;
          const item = createArrowItem(start, end);
          if (item) pushHistory({ type: 'add', el: item });
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
      }
    };
    board.addEventListener('pointerdown', onPointerDown);
    return () => board.removeEventListener('pointerdown', onPointerDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onImport = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const onFileChange = useCallback(
    async (files: FileList | null) => {
      const list = Array.from(files || []);
      for (const f of list) {
        if (f.type.startsWith('image/')) await addImageFromFile(f);
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [addImageFromFile],
  );

  const onInlineFontSizeChange = useCallback(
    (value: number) => {
      const selected = selectedItemRef.current;
      if (!selected || !selected.classList.contains('text-item')) return;
      const textEl = selected.querySelector('.text-content');
      if (!(textEl instanceof HTMLElement)) return;
      const selection = selectionStateRef.current;
      const range = selection?.range;
      const applied = range
        ? applyStyleToRange(textEl, range, { fontSize: `${value}px` })
        : false;
      if (!applied) applyFontSizeToWholeText(textEl, value);
      applyTextToolbarState();
    },
    [applyTextToolbarState],
  );

  const onInlineColorChange = useCallback(
    (value: string) => {
      const selected = selectedItemRef.current;
      if (!selected || !selected.classList.contains('text-item')) return;
      const textEl = selected.querySelector('.text-content');
      if (!(textEl instanceof HTMLElement)) return;
      const selection = selectionStateRef.current;
      const range = selection?.range;
      const applied = range
        ? applyStyleToRange(textEl, range, { color: value })
        : false;
      if (!applied) applyColorToWholeText(textEl, value);
      applyTextToolbarState();
    },
    [applyTextToolbarState],
  );

  return {
    boardRef,
    boardContentRef,
    fileInputRef,
    statusText,
    countText,
    zoomText,
    currentTool,
    uiVisible,
    setUiVisible,
    launchDate,
    boardSize,
    setBoardSize,
    inlineToolbar,
    setTool,
    onImport,
    onFileChange,
    onClearBoard,
    onResetZoom,
    onInlineFontSizeChange,
    onInlineColorChange,
  };
};
