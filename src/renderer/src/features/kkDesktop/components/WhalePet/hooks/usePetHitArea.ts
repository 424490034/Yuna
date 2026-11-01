import { useEffect, useRef } from 'react';
import { IpcMainKey } from '../../../../../../../main/consts';
import type { PetPosition } from './usePetRoam';

/** 可交互矩形（页面坐标） */
export type PetHitRect = { x: number; y: number; width: number; height: number };

/** 上报入参 */
export type PetHitAreaInput = {
  /** 宠物本体矩形（含气泡/按钮所在舞台区域） */
  petRect: PetPosition & { size: number };
  /** 是否贴边（贴边时仅暴露边缘热区） */
  peekSide: 'left' | 'right' | null;
  /** 是否拖拽中（拖拽期间主进程强制可交互） */
  dragging: boolean;
};

/**
 * 桌宠可交互矩形上报（IPC 直发主进程；主进程光标轮询穿透判定数据源）
 * position/peekSide/dragging 任一变化即重报
 */
export const usePetHitArea = (input: PetHitAreaInput): void => {
  /** 最新入参引用 */
  const inputRef = useRef(input);
  inputRef.current = input;

  /** 位置/贴边/拖拽变化即上报 */
  useEffect(() => {
    /** 组装矩形列表 */
    const buildRects = (): PetHitRect[] => {
      const { petRect, peekSide: side } = inputRef.current;
      if (side === 'left') {
        // 贴边热区：左缘 40px 竖条（高=宠物尺寸，底对齐窗口）
        return [{ x: 0, y: window.innerHeight - petRect.size - 8, width: 40, height: petRect.size }];
      }
      if (side === 'right') {
        return [{
          x: window.innerWidth - 40,
          y: window.innerHeight - petRect.size - 8,
          width: 40,
          height: petRect.size,
        }];
      }
      // 本体矩形（含工具按钮外扩）
      return [{
        x: petRect.x - 8,
        y: petRect.y - 8,
        width: petRect.size + 16,
        height: petRect.size + 16,
      }];
    };

    const send = () => {
      window.electron?.ipcRenderer.sendMessage(IpcMainKey.PetHitArea, [
        { rects: buildRects(), dragging: inputRef.current.dragging },
      ]);
    };

    send();
  }, [input.petRect.x, input.petRect.y, input.petRect.size, input.peekSide, input.dragging]);
};
