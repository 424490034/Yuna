/**
 * WacOS 控制中心编辑模式（静态视觉，central.rs:2723-2759）。
 *
 * - 底部「编辑控制/完成」胶囊：112×24、居中、radius 12、11pt medium（:2753-2759）
 * - 编辑态：面板底部追加 2 行空槽（EDIT_ROWS=2，central.rs:74,460），
 *   空槽圆 r=30（T_CAP/2−2）、填充 白.06(暗)/.14(亮)、描边 白.14/.30（:2723-2733）
 * - 磁贴移除徽标「−」：圆 r=10 于磁贴左上角 (left+rr·0.29+2, top+rr·0.29+2)，
 *   命中 ±13（:2740-2747）；本阶段静态展示，不移除任何真实磁贴
 */
import React, { useState } from 'react';
import styled from 'styled-components';

export const ControlCenterEditMode: React.FC<{
  /** 编辑态包裹渲染：给磁贴容器加相对定位以便挂「−」徽标 */
  children?: React.ReactNode;
}> = ({ children }) => {
  const [editing, setEditing] = useState(false);

  return (
    <>
      {/* info 编辑态时 children 外层加标记类，供磁贴「−」徽标 CSS 呈现 */}
      <EditAreaWrap className={editing ? 'cc-editing' : undefined}>
        {children}
        {editing ? (
          <>
            <EditSlotRow>
              {Array.from({ length: 4 }, (_, i) => (
                <EditSlot key={i} />
              ))}
            </EditSlotRow>
            <EditSlotRow>
              {Array.from({ length: 4 }, (_, i) => (
                <EditSlot key={i} />
              ))}
            </EditSlotRow>
          </>
        ) : null}
      </EditAreaWrap>

      <EditPillRow>
        <EditPill
          type="button"
          onClick={() => setEditing((v) => !v)}
          aria-pressed={editing}
        >
          {editing ? '完成' : '编辑控制'}
        </EditPill>
      </EditPillRow>
    </>
  );
};

/* 底部胶囊行：112×24 居中（central.rs:2753-2759） */
const EditPillRow = styled.div`
  display: flex;
  justify-content: center;
  padding-top: 10px;
`;

const EditPill = styled.button`
  width: 112px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 12px;
  background: var(--wacos-cc-tile);
  color: var(--wacos-text-primary);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  outline: none;
  transition: none;

  &:hover {
    background: var(--wacos-cc-tile-on);
  }
`;

/* info 编辑区：编辑态出现 2 行空槽（EDIT_ROWS=2 × (64+12)，central.rs:74,460） */
const EditAreaWrap = styled.div`
  position: relative;
`;

const EditSlotRow = styled.div`
  display: grid;
  grid-template-columns: repeat(4, 64px);
  gap: 12px;
  justify-content: center;
  margin-top: 12px;
`;

/* info 空槽：圆 r=30（直径 60），暗 白.06/.14 描边，亮 白.14/.30（central.rs:2723-2733） */
const EditSlot = styled.div`
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.14);
`;
