import React, {
  memo,
  ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import useBounds from '../hooks/useBounds';
import useStore from '../hooks/useStore';
import useDispatcher from '../hooks/useDispatcher';
import ScreenshotsMagnifier from '../ScreenshotsMagnifier';
import { Point, Position, Bounds } from '../types';
import getBoundsByPoints from './getBoundsByPoints';
import styled from 'styled-components';
import { IpcMainKey } from '../../../consts/ipcRenderer';
import { useScreenshotWindows } from '../../../features/screenshots/apis';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default memo(function ScreenshotsBackground(): ReactElement<any> | null {
  const [, fetchScreenshotWindows] = useScreenshotWindows();
  const { url, image, width, height, windows, displayId } = useStore();
  const { call } = useDispatcher();
  const [bounds, boundsDispatcher] = useBounds();

  const elRef = useRef<HTMLDivElement>(null);
  const pointRef = useRef<Point | null>(null);
  // 用来判断鼠标是否移动过
  // 如果没有移动过位置，则mouseup时不更新
  const isMoveRef = useRef<boolean>(false);
  const dragThresholdPx = 8;
  const isDraggingRef = useRef<boolean>(false);
  const [position, setPosition] = useState<Position | null>(null);
  const [hoverRect, setHoverRect] = useState<Bounds | null>(null);

  const updateBounds = useCallback(
    (p1: Point, p2: Point) => {
      if (!elRef.current) {
        return;
      }
      const { x, y } = elRef.current.getBoundingClientRect();

      boundsDispatcher.set(
        getBoundsByPoints(
          {
            x: p1.x - x,
            y: p1.y - y,
          },
          {
            x: p2.x - x,
            y: p2.y - y,
          },
          width,
          height,
        ),
      );
    },
    [width, height, boundsDispatcher],
  );

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) {
        return;
      }
      if (pointRef.current || bounds) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey) {
        if (!elRef.current) return;
        const rect = elRef.current.getBoundingClientRect();
        const px = e.clientX - rect.x;
        const py = e.clientY - rect.y;
        (async () => {
          let winList = windows;
          if (
            (!winList || winList.length === 0) &&
            typeof displayId === 'number'
          ) {
            const resp = await fetchScreenshotWindows({
              data: {
                displayId,
              },
            });
            const data = (resp?.data ?? resp) as {
              windows?: Array<{
                x: number;
                y: number;
                width: number;
                height: number;
                z: number;
                title?: string;
              }>;
            };
            winList = data?.windows ?? [];
          }
          if (winList && winList.length > 0) {
            const candidates = winList.filter(
              (w) =>
                px >= w.x &&
                px <= w.x + w.width &&
                py >= w.y &&
                py <= w.y + w.height,
            );
            candidates.sort((a, b) => {
              if (a.z !== b.z) return a.z - b.z;
              const aa = a.width * a.height;
              const bb = b.width * b.height;
              return aa - bb;
            });
            const hit = candidates[0];
            if (hit) {
              const hx = Math.max(0, Math.min(hit.x, width));
              const hy = Math.max(0, Math.min(hit.y, height));
              const hw = Math.max(0, Math.min(hit.width, width - hx));
              const hh = Math.max(0, Math.min(hit.height, height - hy));
              boundsDispatcher.set({ x: hx, y: hy, width: hw, height: hh });
            } else {
              boundsDispatcher.set({ x: 0, y: 0, width, height });
            }
          } else {
            boundsDispatcher.set({ x: 0, y: 0, width, height });
          }
        })();
        return;
      }
      pointRef.current = {
        x: e.clientX,
        y: e.clientY,
      };
      isMoveRef.current = false;
    },
    [
      bounds,
      boundsDispatcher,
      displayId,
      fetchScreenshotWindows,
      height,
      width,
      windows,
    ],
  );

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      // 拖拽优先：拖拽过程中不进行悬停计算，避免卡顿
      if (pointRef.current) {
        const dx = e.clientX - pointRef.current.x;
        const dy = e.clientY - pointRef.current.y;
        const exceed =
          Math.abs(dx) >= dragThresholdPx || Math.abs(dy) >= dragThresholdPx;
        if (exceed) {
          updateBounds(pointRef.current, {
            x: e.clientX,
            y: e.clientY,
          });
          isMoveRef.current = true;
          if (!isDraggingRef.current) {
            isDraggingRef.current = true;
            if (typeof call === 'function') {
              call('onDragStart');
            }
          }
        } else {
          isMoveRef.current = false;
        }
        return;
      }

      if (elRef.current) {
        const rect = elRef.current.getBoundingClientRect();
        if (
          e.clientX < rect.left ||
          e.clientY < rect.top ||
          e.clientX > rect.right ||
          e.clientY > rect.bottom
        ) {
          setPosition(null);
          setHoverRect(null);
        } else {
          setPosition({
            x: e.clientX - rect.x,
            y: e.clientY - rect.y,
          });
          if (!bounds) {
            const px = e.clientX - rect.x;
            const py = e.clientY - rect.y;
            if (windows && windows.length > 0) {
              const candidates = windows.filter(
                (w) =>
                  px >= w.x &&
                  px <= w.x + w.width &&
                  py >= w.y &&
                  py <= w.y + w.height,
              );
              candidates.sort((a, b) => {
                if (a.z !== b.z) return a.z - b.z;
                const aa = a.width * a.height;
                const bb = b.width * b.height;
                return aa - bb;
              });
              const hit = candidates[0];
              if (hit) {
                if (!hit.title || hit.title.length === 0) {
                  setHoverRect({ x: 0, y: 0, width, height });
                } else {
                  const hx = Math.max(0, Math.min(hit.x, width));
                  const hy = Math.max(0, Math.min(hit.y, height));
                  const hw = Math.max(0, Math.min(hit.width, width - hx));
                  const hh = Math.max(0, Math.min(hit.height, height - hy));
                  setHoverRect({ x: hx, y: hy, width: hw, height: hh });
                }
              } else {
                setHoverRect({ x: 0, y: 0, width, height });
              }
            } else {
              setHoverRect({ x: 0, y: 0, width, height });
            }
          }
        }
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (!pointRef.current) {
        return;
      }

      if (isMoveRef.current) {
        updateBounds(pointRef.current, {
          x: e.clientX,
          y: e.clientY,
        });
        if (displayId !== undefined) {
          window.electron?.ipcRenderer.sendMessage(
            IpcMainKey.ShotScreenFocusDisplay,
            [{ displayId }],
          );
        }
      }
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        if (typeof call === 'function') {
          call('onDragEnd');
        }
      }
      pointRef.current = null;
      isMoveRef.current = false;
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updateBounds]);

  useLayoutEffect(() => {
    if (!image || bounds) {
      // 重置位置
      setPosition(null);
      setHoverRect(null);
    }
  }, [image, bounds]);

  // 没有加载完不显示图片
  if (!url || !image) {
    return null;
  }

  return (
    <Wrapper
      ref={elRef}
      className="screenshots-background"
      onMouseDown={onMouseDown}
    >
      <img className="screenshots-background-image" src={url} />
      {hoverRect && !bounds && (
        <HoverHighlight
          style={{
            left: hoverRect.x,
            top: hoverRect.y,
            width: hoverRect.width,
            height: hoverRect.height,
          }}
        />
      )}
      {position && !bounds && (
        <ScreenshotsMagnifier x={position?.x} y={position?.y} />
      )}
    </Wrapper>
  );
});

const Wrapper = styled.div`
  &.screenshots-background {
    width: 100%;
    height: 100%;
    position: relative;

    &-image {
      width: 100%;
      height: 100%;
      display: block;
      border: none;
      outline: none;
      image-rendering: -webkit-optimize-contrast;
      image-rendering: crisp-edges;
      -webkit-font-smooting: antialiased;
    }

    &-mask {
      width: 100%;
      height: 100%;
      position: absolute;
      top: 0;
      right: 0;
      bottom: 0;
      left: 0;
      background-color: rgba(0, 0, 0, 0.3);
    }
  }
`;

const HoverHighlight = styled.div`
  position: absolute;
  pointer-events: none;
  border-radius: 6px;
  border: 2px solid #ffd54f;
  box-shadow:
    0 0 0 2px #ffd54f inset,
    0 0 8px 2px rgba(255, 213, 79, 0.6);
  transition:
    left 120ms ease,
    top 120ms ease,
    width 120ms ease,
    height 120ms ease,
    box-shadow 180ms ease,
    opacity 120ms ease;
  opacity: 1;
  &::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 6px;
    border: 2px dashed rgba(255, 213, 79, 0.9);
    animation: hoverHighlightDash 1200ms linear infinite;
  }
  @keyframes hoverHighlightDash {
    0% {
      clip-path: inset(0 0 0 0);
      filter: drop-shadow(0 0 2px rgba(255, 213, 79, 0.4));
    }
    50% {
      filter: drop-shadow(0 0 6px rgba(255, 213, 79, 0.8));
    }
    100% {
      clip-path: inset(0 0 0 0);
      filter: drop-shadow(0 0 2px rgba(255, 213, 79, 0.4));
    }
  }
`;
