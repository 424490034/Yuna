import { t } from '../../../../i18n';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import type { TaskStatus } from '../../../../../../apis/aria2/query';
import { DownloaderTheme } from '../../../../styles/tokens';

/** 分片画布容器 */
const Wrap = styled.div`
  display: flex;
  gap: 20px;
  min-height: 160px;
`;

/** 画布滚动区 */
const CanvasScroll = styled.div`
  flex: 1;
  min-width: 0;
  max-height: 220px;
  overflow: auto;
`;

/** 画布 */
const Canvas = styled.canvas`
  display: block;
  width: 100%;
`;

/** 图例 */
const Legend = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 160px;
  flex-shrink: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 空态 */
const Empty = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 160px;
  width: 100%;
  font-size: ${DownloaderTheme.fontSize.body};
  color: var(--dl-muted-foreground);
`;

/** 分片页属性 */
export interface PiecesTabProps {
  /** 任务状态 */
  status?: TaskStatus;
}

/**
 * 下载任务分片页
 * 使用 Canvas 绘制分片完成情况，支持自适应宽度与滚动
 * @param props 分片页属性
 * @returns 分片页元素
 */
export const PiecesTab: React.FC<PiecesTabProps> = ({
  status,
}: PiecesTabProps) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);

  // 解析分片位图
  const pieces = useMemo(() => {
    const bitfield = status?.bitfield ?? '';
    if (!bitfield) {
      return [];
    }
    const result: boolean[] = [];
    for (const char of bitfield) {
      const value = Number.parseInt(char, 16);
      if (Number.isNaN(value)) {
        continue;
      }
      for (let bit = 3; bit >= 0; bit -= 1) {
        result.push(((value >> bit) & 1) === 1);
      }
    }
    return result;
  }, [status?.bitfield]);

  const completed = pieces.filter(Boolean).length;

  // 监听容器宽度
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setWidth(entry.contentRect.width);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // 绘制分片画布
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || pieces.length === 0) {
      return;
    }
    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }

    const cell = 4;
    const gap = 1;
    const columns = Math.max(1, Math.floor((width + gap) / (cell + gap)));
    const rows = Math.ceil(pieces.length / columns);
    const height = Math.max(28, rows * (cell + gap));
    const ratio = window.devicePixelRatio || 1;

    canvas.width = Math.max(1, Math.floor(width * ratio));
    canvas.height = Math.max(1, Math.floor(height * ratio));
    canvas.style.height = `${height}px`;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const styles = getComputedStyle(canvas);
    const pendingColor =
      styles.getPropertyValue('--dl-muted').trim() ||
      DownloaderTheme.color.selection;
    const doneColor = DownloaderTheme.color.chartDown;

    pieces.forEach((done, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      context.fillStyle = done ? doneColor : pendingColor;
      context.fillRect(
        column * (cell + gap),
        row * (cell + gap),
        cell,
        cell,
      );
    });
  }, [pieces, width]);

  if (pieces.length === 0) {
    return <Empty>{t("No piece visualization available")}</Empty>;
  }

  return (
    <Wrap>
      <CanvasScroll ref={scrollRef}>
        <Canvas
          ref={canvasRef}
          aria-label={t("Pieces completed {0} / {1}", { "0": completed, "1": pieces.length })}
        />
      </CanvasScroll>
      <Legend>
        <span>{t("Piece size:")}{' '}{status?.pieceLength ?? '—'} B</span>
        <span>{t("Piece count:")}{' '}{status?.numPieces ?? pieces.length}</span>
        <span>
          {t("Completed:")}{' '}{completed} / {pieces.length}
        </span>
        <span>{t("Green means completed; gray means incomplete")}</span>
      </Legend>
    </Wrap>
  );
};
