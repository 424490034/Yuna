/**
 * TableGridPopover - Typora 风格表格行列选择弹窗
 *
 * 点击工具栏表格按钮后弹出网格，支持鼠标悬停选择行列数，
 * 点击确认后插入指定尺寸的表格。
 */
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

/* ── 常量 ── */

/** 网格最大列数 */
const MAX_COLS = 8;
/** 网格最大行数 */
const MAX_ROWS = 8;
/** 每格尺寸（px） */
const CELL_SIZE = 18;
/** 格间距（px） */
const CELL_GAP = 2;

/* ── 样式定义 ── */

/** 弹窗容器 */
const PopoverWrapper = styled.div`
  position: absolute;
  top: 100%;
  left: 0;
  z-index: 1000;
  margin-top: 4px;
`;

const PopoverCard = styled.div`
  background: ${(props) => props.theme.cardBg};
  border: 1px solid ${(props) => props.theme.cardBorder};
  border-radius: 8px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
  padding: 12px;
`;

/** 网格容器 */
const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(${MAX_COLS}, ${CELL_SIZE}px);
  gap: ${CELL_GAP}px;
`;

/** 单个网格单元 */
const Cell = styled.div<{ $highlighted: boolean }>`
  width: ${CELL_SIZE}px;
  height: ${CELL_SIZE}px;
  border-radius: 2px;
  background: ${(props) => (props.$highlighted ? props.theme.editActiveBorder : props.theme.cardBorder)};
  cursor: pointer;
  transition: background 0.08s;

  &:hover {
    background: ${(props) => props.theme.editActiveBorder};
  }
`;

/** 尺寸提示文字 */
const SizeLabel = styled.div`
  margin-top: 8px;
  text-align: center;
  font-size: ${FontSize.XSmall};
  color: ${(props) => props.theme.textSecondary};
  font-weight: ${FontWeight.Medium};
  user-select: none;
`;

/** 底部操作栏 */
const Actions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid ${(props) => props.theme.cardBorder};
`;

const ActionBtn = styled.button`
  padding: 4px 12px;
  border-radius: 4px;
  border: 1px solid ${(props) => props.theme.cardBorder};
  background: ${(props) => props.theme.cardBg};
  color: ${(props) => props.theme.textPrimary};
  font-size: ${FontSize.XSmall};
  cursor: pointer;
  transition: background 0.12s;

  &:hover {
    background: ${(props) => props.theme.previewHoverBg};
  }
`;

const InsertBtn = styled(ActionBtn)`
  background: ${(props) => props.theme.editActiveBorder};
  color: #ffffff;
  border-color: ${(props) => props.theme.editActiveBorder};
  font-weight: ${FontWeight.SemiBold};

  &:hover {
    opacity: 0.9;
    background: ${(props) => props.theme.editActiveBorder};
  }
`;

/* ── 组件 ── */

interface TableGridPopoverProps {
  /** 插入表格回调 */
  onInsert: (rows: number, cols: number) => void;
  /** 关闭弹窗 */
  onClose: () => void;
}

export const TableGridPopover = memo<TableGridPopoverProps>(function TableGridPopover({ onInsert, onClose }) {
  /** 悬停中的行列数 */
  const [hoverRC, setHoverRC] = useState<{ rows: number; cols: number }>({ rows: 1, cols: 1 });
  /** 弹窗容器 ref */
  const popoverRef = useRef<HTMLDivElement>(null);

  /** 点击外部关闭 */
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    // 延迟添加，避免触发自身
    const timer = setTimeout(() => {
      document.addEventListener('mousedown', handleClick);
    }, 0);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClick);
    };
  }, [onClose]);

  /** 插入表格 */
  const handleInsert = useCallback(() => {
    onInsert(hoverRC.rows, hoverRC.cols);
    onClose();
  }, [hoverRC, onInsert, onClose]);

  return (
    <PopoverWrapper ref={popoverRef}>
      <PopoverCard>
        <Grid>
          {Array.from({ length: MAX_ROWS * MAX_COLS }, (_, i) => {
            const row = Math.floor(i / MAX_COLS) + 1;
            const col = (i % MAX_COLS) + 1;
            const highlighted = row <= hoverRC.rows && col <= hoverRC.cols;
            return (
              <Cell
                key={i}
                $highlighted={highlighted}
                onMouseEnter={() => setHoverRC({ rows: row, cols: col })}
                onClick={() => {
                  onInsert(row, col);
                  onClose();
                }}
              />
            );
          })}
        </Grid>
        <SizeLabel>
          {hoverRC.rows} × {hoverRC.cols}
        </SizeLabel>
        <Actions>
          <ActionBtn onClick={onClose}>取消</ActionBtn>
          <InsertBtn onClick={handleInsert}>插入</InsertBtn>
        </Actions>
      </PopoverCard>
    </PopoverWrapper>
  );
});
