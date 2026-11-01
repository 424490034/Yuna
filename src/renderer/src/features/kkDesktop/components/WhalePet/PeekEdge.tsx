import React, { useCallback } from 'react';
import styled from 'styled-components';
import peekEdgeSrc from '../../assets/peek/peek-edge.png';
import type { PeekSide } from './hooks/usePetRoam';

/** 贴边方向（与漫游引擎共用类型） */
export type { PeekSide };

/** 贴边露出宽度（暴露在视口边缘的热区/可视宽度） */
const PEEK_VISIBLE_PX = 40;

/** 贴边容器（锚定视口左/右缘，宽度即露出热区） */
const PeekBox = styled.div<{ $side: PeekSide }>`
  position: absolute;
  top: 0;
  bottom: 0;
  ${({ $side }) => ($side === 'left' ? 'left: 0;' : 'right: 0;')}
  width: ${PEEK_VISIBLE_PX}px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  cursor: pointer;
  z-index: 30;
`;

/** 贴边条图（高=宠物尺寸，裁切原图靠边缘一侧的 40px 竖条；右缘取镜像） */
const PeekImage = styled.img<{ $size: number; $side: PeekSide }>`
  width: ${PEEK_VISIBLE_PX}px;
  height: ${({ $size }) => $size}px;
  margin-bottom: 8px;
  object-fit: cover;
  object-position: ${({ $side }) => ($side === 'left' ? 'left center' : 'right center')};
  ${({ $side }) => ($side === 'right' ? 'transform: scaleX(-1);' : '')}
  pointer-events: none;
`;

/** 贴边偷看层入参 */
export type PeekEdgeProps = {
  /** 贴边方向 */
  side: PeekSide;
  /** 宠物显示尺寸（贴边图高度） */
  size: number;
  /** 点击唤出回调 */
  onWake: () => void;
  /** 指针进入热区（可选；穿透已由主进程守卫接管） */
  onEnter?: () => void;
  /** 指针离开热区（可选） */
  onLeave?: () => void;
};

/** 贴边偷看层（本体隐藏，仅贴边图半露约 40px，点击热区唤出） */
export const PeekEdge: React.FC<PeekEdgeProps> = ({ side, size, onWake, onEnter, onLeave }) => {
  /** 点击唤出 */
  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      onWake();
    },
    [onWake],
  );

  return (
    <PeekBox $side={side} data-pet-hit onClick={handleClick} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <PeekImage src={peekEdgeSrc} $size={size} $side={side} alt="peek" />
    </PeekBox>
  );
};
