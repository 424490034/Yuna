import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clampPetPosition,
  detectEdgeSide,
  pickRoamTarget,
} from '../utils/roam';

/** 宠物舞台位置（视口内绝对坐标，px） */
export type PetPosition = { x: number; y: number };

/** 贴边方向 */
export type PeekSide = 'left' | 'right';

/** 位置引擎入参 */
export type PetRoamOptions = {
  /** 宠物显示尺寸 */
  petSize: number;
  /** 固定位置 X（null=用默认右下角） */
  posX: number | null;
  /** 固定位置 Y（null=用默认右下角） */
  posY: number | null;
  /** 拖动开始回调 */
  onDragStartMove: () => void;
  /** 拖动落定回调（附带落点与贴边判定结果） */
  onDragSettle: (position: PetPosition, side: PeekSide | null) => void;
};

/** 位置引擎控制器 */
export type PetRoamController = {
  /** 当前位置 */
  position: PetPosition;
  /** 当前贴边方向（null=未贴边） */
  peekSide: PeekSide | null;
  /** 拖动开始（记录拖拽会话起点） */
  dragStart: () => void;
  /** 拖动位移（实时更新位置） */
  dragMove: (delta: { x: number; y: number }) => void;
  /** 拖动结束（贴边判定） */
  dragEnd: () => void;
  /** 唤出（从贴边回到原位） */
  wake: () => void;
  /** 固定到指定位置 */
  fixTo: (x: number, y: number) => void;
};

/** 宠物位置引擎（固定位置 + 用户拖动；无自动漫游） */
export const usePetRoam = (options: PetRoamOptions): PetRoamController => {
  /** 当前位置 state（初始：设置位置或默认右下角） */
  const [position, setPosition] = useState<PetPosition>(() =>
    options.posX !== null && options.posY !== null
      ? clampPetPosition(options.posX, options.posY, options.petSize)
      : pickRoamTarget(options.petSize),
  );
  /** 当前贴边方向 */
  const [peekSide, setPeekSide] = useState<PeekSide | null>(null);
  /** 最新位置引用（回调闭包读取） */
  const positionRef = useRef(position);
  positionRef.current = position;
  /** 拖动会话起点 */
  const dragBaseRef = useRef<PetPosition | null>(null);
  /** 最新入参引用 */
  const optionsRef = useRef(options);
  optionsRef.current = options;

  /** 落地设置位置 */
  const applyPosition = useCallback((next: PetPosition) => {
    positionRef.current = next;
    setPosition(next);
  }, []);

  /** 设置联动：posX/posY 均有值时钉住位置 */
  useEffect(() => {
    if (options.posX !== null && options.posY !== null) {
      applyPosition(clampPetPosition(options.posX, options.posY, options.petSize));
    }
  }, [options.posX, options.posY, options.petSize, applyPosition]);

  /** 拖动开始（记录起点并通知状态机） */
  const dragStart = useCallback(() => {
    dragBaseRef.current = positionRef.current;
    optionsRef.current.onDragStartMove();
  }, []);

  /** 拖动位移（拖拽会话期间更新位置） */
  const dragMove = useCallback(
    (delta: { x: number; y: number }) => {
      const base = dragBaseRef.current;
      if (!base) {
        return;
      }
      applyPosition(
        clampPetPosition(base.x + delta.x, base.y + delta.y, optionsRef.current.petSize),
      );
    },
    [applyPosition],
  );

  /** 拖动结束（贴边判定并回调落点） */
  const dragEnd = useCallback(() => {
    const current = positionRef.current;
    dragBaseRef.current = null;
    const side = detectEdgeSide(current.x, optionsRef.current.petSize);
    if (side) {
      setPeekSide(side);
    }
    optionsRef.current.onDragSettle(current, side);
  }, []);

  /** 唤出（贴边回到贴边前位置） */
  const wake = useCallback(() => {
    setPeekSide(null);
    applyPosition(clampPetPosition(
      window.innerWidth - optionsRef.current.petSize - 24,
      window.innerHeight - optionsRef.current.petSize - 8,
      optionsRef.current.petSize,
    ));
  }, [applyPosition]);

  /** 固定到指定位置（夹取到视口内） */
  const fixTo = useCallback(
    (x: number, y: number) => {
      applyPosition(clampPetPosition(x, y, optionsRef.current.petSize));
    },
    [applyPosition],
  );

  return { position, peekSide, dragStart, dragMove, dragEnd, wake, fixTo };
};
