/**
 * PetInstance — 单实例渲染单元（PetStageGroup 遍历 pets[] 的 N 实例编排消费）。
 *
 * 组装：StagePosition 物理定位 + PetStage 双缓冲舞台 + PetBubble 每实例气泡。
 * 动画/交互回调与气泡文案经 props 注入（编排层路由 petId）；本组件不做编排决策。
 */
import React, { forwardRef, memo, useCallback } from 'react';
import styled from 'styled-components';
import cursorGrab from '../../../assets/pic/cursor-grab.png';
import cursorGrabbing from '../../../assets/pic/cursor-grabbing.png';
import { PetBubble, type PetBubbleItem } from '../PetBubble';
import { PetStage, type PetStageController, type PetStageProps } from '../PetStage';

/** 实例视图数据（driver 快照与实例设置的并集切片；编排层组装） */
export interface PetInstanceSnapshotView {
  /** 实例唯一 id */
  id: string;
  /** 舞台左上角窗口内 x（px） */
  x: number;
  /** 舞台左上角窗口内 y（px） */
  y: number;
  /** 舞台边长（该实例显示尺寸） */
  size: number;
  /** 朝向（right=镜像） */
  facing: 'left' | 'right';
  /** 挤压 scaleY（1=无挤压） */
  scaleY: number;
  /** 素材包根目录名（已登记 pack 实例动画走 /pet-asset 静态路由；缺省内置表） */
  packRoot?: string;
}

/** PetInstance 入参 */
export type PetInstanceProps = {
  /** 实例视图数据（key=id 由编排层保证唯一） */
  instance: PetInstanceSnapshotView;
  /** 舞台控制器挂载回调（编排层注册 play 路由表） */
  onStageReady: (id: string, controller: PetStageController | null) => void;
  /** 当前展示气泡文案（编排层按 petId 路由；空串隐藏） */
  bubbleMessage: string;
  /** 打字机覆盖文案（workOutput 后写覆盖语义保留） */
  bubbleOverride?: string;
  /** 气泡方位（编排层按窗口空间自动选位） */
  bubblePlacement: 'top' | 'bottom' | 'left' | 'right';
  /** 全局界面字号（气泡字号缩放因子） */
  font: number;
  /** 角标插槽（渲染进本体盒内左上角随实例移动；编排层仅传给主实例） */
  cornerSlot?: React.ReactNode;
  /** 气泡点击回调（携带队列项） */
  onBubbleClick?: (item: PetBubbleItem) => void;
  /** 悬停进入（编排层按实例路由） */
  onPointerEnter?: () => void;
  /** 悬停离开 */
  onPointerLeave?: () => void;
  /** 指针按下（带实例 id 路由；拖拽选中实例依据） */
  onPointerDownAt?: (petId: string) => void;
};

/** 实例锚点层（物理快照坐标定位；z-index 按入参序） */
const InstancePosition = styled.div<{ $x: number; $y: number; $size: number }>`
  position: absolute;
  left: ${({ $x }) => $x}px;
  top: ${({ $y }) => $y}px;
  width: ${({ $size }) => $size}px;
  height: ${({ $size}) => $size}px;
  /* info 仅宠物本体方形恢复点击，父级透明区保持穿透 */
  pointer-events: auto;
`;

/** 实例内部包装（气泡锚点相对定位） */
const InstanceBox = styled.div`
  -webkit-app-region: no-drag;
  position: relative;
  width: 100%;
  height: 100%;
  pointer-events: auto;
  cursor: url(${cursorGrab}) 16 16, grab;

  &:active {
    cursor: url(${cursorGrabbing}) 16 16, grabbing;
  }
`;

/** 单实例渲染（双缓冲舞台 + 气泡；pointer 事件经 props 透传给舞台） */
export const PetInstance = memo(
  forwardRef<HTMLDivElement, PetInstanceProps>((props, ref) => {
    const {
      instance,
      onStageReady,
      bubbleMessage,
      bubbleOverride,
      bubblePlacement,
      font,
      cornerSlot,
      onBubbleClick,
      onPointerEnter,
      onPointerLeave,
      onPointerDownAt,
      ...stageProps
    } = props;
    /** 指针/交互事件绑定（编排层注入，透传给 PetStage；剩余 props 与舞台入参同构，size 由实例快照锁定） */
    const binders = stageProps as Partial<Omit<PetStageProps, 'size'>>;

    /** 舞台控制器挂载（引用保持稳定，避免每次渲染 detach/attach 造成舞台路由抖动） */
    const handleStageRef = useCallback(
      (controller: PetStageController | null): void => {
        onStageReady(instance.id, controller);
      },
      [instance.id, onStageReady],
    );

    /** 指针按下（先路由实例 id 再透传原始事件） */
    const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
      onPointerDownAt?.(instance.id);
      binders.onPointerDown?.(event);
    };

    return (
      <InstancePosition
        ref={ref}
        $x={instance.x}
        $y={instance.y}
        $size={instance.size}
        data-pet-instance={instance.id}
      >
        <InstanceBox>
          {/* 角标插槽（麦克风等；absolute 相对本体盒左上角定位，负偏移由父层 overflow visible 放行） */}
          {cornerSlot}
          <PetBubble
            message={bubbleMessage}
            override={bubbleOverride}
            placement={bubblePlacement}
            petSize={instance.size}
            font={font}
            packRoot={instance.packRoot}
            onClick={onBubbleClick}
          />
          <PetStage
            packRoot={instance.packRoot}
            facingRight={instance.facing === 'right'}
            squashScaleY={instance.scaleY}
            ref={handleStageRef}
            onPointerEnter={onPointerEnter}
            onPointerLeave={onPointerLeave}
            onPointerDown={handlePointerDown}
            {...binders}
            // info 实例快照尺寸为唯一事实源，置于展开之后确保 binder 载荷不覆盖
            size={instance.size}
          />
        </InstanceBox>
      </InstancePosition>
    );
  }),
);

PetInstance.displayName = 'PetInstance';
