import React, { useMemo } from 'react';
import styled from 'styled-components';
import type { TaskStatus } from '../../../../../../apis/aria2/query';
import { DownloaderTheme } from '../../../../styles/tokens';

/** 分片容器 */
const Wrap = styled.div`
  display: flex;
  gap: 16px;
  min-height: 120px;
`;

/** 画布 */
const Canvas = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 1px;
  align-content: flex-start;
  flex: 1;
  min-width: 0;
  direction: ltr;
`;

/** 分片单元 */
const Piece = styled.span<{ $done: boolean }>`
  width: 4px;
  height: 4px;
  border-radius: 1px;
  background: ${(props) => (props.$done ? '#22c55e' : 'var(--dl-muted)')};
`;

/** 图例 */
const Legend = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 160px;
  flex-shrink: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 空态 */
const Empty = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 120px;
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
 * 检查器分片页
 * @param props 分片页属性
 * @returns 分片页元素
 */
export const PiecesTab: React.FC<PiecesTabProps> = ({ status }: PiecesTabProps) => {
  // 解析分片位图
  const pieces = useMemo(() => {
    const bitfield = status?.bitfield ?? '';
    if (!bitfield) {
      return [];
    }
    const result: boolean[] = [];
    for (const char of bitfield) {
      const value = Number.parseInt(char, 16);
      for (let bit = 3; bit >= 0; bit -= 1) {
        result.push(((value >> bit) & 1) === 1);
      }
    }
    return result;
  }, [status?.bitfield]);

  const completed = pieces.filter(Boolean).length;

  if (pieces.length === 0) {
    return <Empty>暂无分片信息</Empty>;
  }

  return (
    <Wrap>
      <Canvas>
        {pieces.map((done, index) => (
          <Piece key={index} $done={done} />
        ))}
      </Canvas>
      <Legend>
        <span>分片大小：{status?.pieceLength ?? '—'} B</span>
        <span>分片数量：{status?.numPieces ?? pieces.length}</span>
        <span>
          已完成：{completed} / {pieces.length}
        </span>
        <span>绿色表示已完成，灰色表示未完成</span>
      </Legend>
    </Wrap>
  );
};
