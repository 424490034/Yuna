import React, { useCallback, useRef, useState } from 'react';
import styled from 'styled-components';
import { KKOrb } from '../../wallpaper/components/kk/components/KKOrb';
import { usePetHitArea, type PetInstanceState } from './WhalePet/hooks/usePetHitArea';
import { PetContextMenu, type PetMenuItem, type PetMenuItemId } from './WhalePet/PetContextMenu';
import type { PetThirdMenuItem } from './WhalePet/petMenuModel';
import { IconSize } from '../../wallpaper/themes/macos/consts/dock';
import type { PetWindowController } from './WhalePet/hooks/usePetWindow';

/** 精灵球显示尺寸（px，固定规格） */
const ORB_SIZE = 112;

/** 拖动判定阈值（px，低于该位移视为点击） */
const DRAG_THRESHOLD_PX = 5;

/** 精灵球层（主进程铺放坐标定位；原生接收指针事件与窗口拖动） */
const OrbLayer = styled.div<{ $x: number; $y: number }>`
  position: absolute;
  left: ${({ $x }) => $x}px;
  top: ${({ $y }) => $y}px;
  width: ${ORB_SIZE}px;
  height: ${ORB_SIZE}px;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
  -webkit-app-region: no-drag;
  z-index: 10;
`;

/** 看板外部点击遮罩 */
const BoardBackdrop = styled.div`
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: auto;
  -webkit-app-region: no-drag;
`;

/** 组件入参 */
export type OrbPetProps = {
  /** 铺放坐标（主进程布局推送） */
  layout: { x: number; y: number };
  /** 窗口控制代理（拖动/贴边与鲸鱼娘共享链路） */
  petWindow: PetWindowController;
  /** 看板打开态 */
  boardOpen: boolean;
  /** 任务面板打开态 */
  tasksOpen: boolean;
  /** 看板/任务面板关闭回调 */
  onBoardClose: () => void;
  /** 右键菜单项（父级按形态统一构建） */
  menuItems: PetMenuItem[];
  /** 右键菜单选择回调（动作统一由父级分发） */
  onMenuSelect: (id: PetMenuItemId) => void;
  /** 第三方菜单项列表（T8 契约；父级订阅推送传入） */
  thirdPartyItems?: PetThirdMenuItem[];
  /** 触发实例 id（第三方点击上报与动作事件负载携带） */
  petId?: string;
  /** 宿主是否睡觉中（「睡觉/起来」文案切换；orb 无睡觉态恒 false） */
  sleeping?: boolean;
};

/** 精灵球形态桌宠（本地交互 + 窗口拖动 + 右键菜单 + 穿透上报） */
export const OrbPet: React.FC<OrbPetProps> = ({
  layout,
  petWindow,
  boardOpen,
  tasksOpen,
  onBoardClose,
  menuItems,
  onMenuSelect,
  thirdPartyItems = [],
  petId = 'main',
  sleeping = false,
}) => {
  /** 右键菜单状态 */
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  /** 窗口控制代理引用（拖动回调闭包稳定） */
  const petWindowRef = useRef(petWindow);
  petWindowRef.current = petWindow;
  /** 拖动会话已开始（主进程抓取偏移仅登记一次） */
  const dragStartedRef = useRef(false);
  /** 指针按下起点（屏幕坐标，用于判断是否超过拖动阈值） */
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  /** 组装精灵球实例状态快照（静态画面无动画与气泡，动画名留空） */
  const getPetState = useCallback(
    (): PetInstanceState | null => ({
      id: 'main',
      x: layout.x,
      y: layout.y,
      facing: 'left',
      anim: '',
      sleeping: false,
      bubble: null,
    }),
    [layout],
  );

  /** 可交互矩形上报（穿透守卫数据源） */
  usePetHitArea({
    getPetRect: useCallback(() => ({ x: layout.x, y: layout.y, size: ORB_SIZE }), [layout]),
    peekSide: null,
    boardOpen,
    tasksOpen,
    contextMenuOpen: contextMenu !== null,
    bubbleVisible: false,
    getPetState,
  });

  /** 指针按下（只记录起点，移动超阈值后才真正进入拖动） */
  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    // info 仅左键进入拖动，右键留给上下文菜单
    if (e.button !== 0) {
      return;
    }
    dragStartRef.current = { x: e.screenX, y: e.screenY };
    dragStartedRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  /** 指针移动（超阈值进入拖动，按屏幕坐标交给主进程跨屏迁移） */
  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      /** 按下起点；未按下或非左键时忽略 */
      const start = dragStartRef.current;
      if (!start || e.buttons !== 1) {
        return;
      }
      if (!dragStartedRef.current) {
        if (
          Math.abs(e.screenX - start.x) < DRAG_THRESHOLD_PX &&
          Math.abs(e.screenY - start.y) < DRAG_THRESHOLD_PX
        ) {
          return;
        }
        dragStartedRef.current = true;
        petWindowRef.current.dragStart(start);
      }
      petWindowRef.current.dragMove({ x: e.screenX, y: e.screenY });
    },
    [],
  );

  /** 结束指针会话（仅真正拖动过才提交，普通点击不触发拖动结算） */
  const finishPointer = useCallback(() => {
    if (dragStartedRef.current) {
      petWindowRef.current.dragEnd();
    }
    dragStartedRef.current = false;
    dragStartRef.current = null;
  }, []);

  /** 菜单关闭 */
  const handleMenuClose = useCallback(() => {
    setContextMenu(null);
  }, []);

  return (
    <>
      {/* 📊 看板/任务面板打开时的外部点击遮罩（data-pet-hit：模态化并集窗口，点击面板与宠物以外区域即关闭） */}
      {(boardOpen || tasksOpen) && <BoardBackdrop onClick={onBoardClose} data-pet-hit />}
      <OrbLayer
        $x={layout.x}
        $y={layout.y}
        data-pet-hit
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        <KKOrb iconSize={IconSize.Large} showStatus enableFixedPosition={false} />
      </OrbLayer>
      {contextMenu && (
        <PetContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={menuItems}
          onSelect={onMenuSelect}
          onClose={handleMenuClose}
          thirdPartyItems={thirdPartyItems}
          petId={petId}
          sleeping={sleeping}
        />
      )}
    </>
  );
};
