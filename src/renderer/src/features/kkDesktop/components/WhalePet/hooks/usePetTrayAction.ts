import { useEffect } from 'react';
import { PET_MENU_ACTION_EVENT, type PetMenuActionDetail } from '../petMenuModel';

/** 托盘动作下发频道（与 main/consts IpcMainKey.PetTrayAction 一致） */
const PET_TRAY_ACTION_CHANNEL = 'pet:tray-action';

/** 托盘下发动作负载（与渲染层 pet-menu:action 同一形状） */
type PetTrayActionPayload = {
  /** 动作 id（sleep=睡觉/起来切换；home=回到原位） */
  action: 'sleep' | 'home';
  /** 目标实例 id */
  petId: string;
};

/**
 * 订阅桌宠托盘动作并转成 pet-menu:action 窗口事件
 *
 * 托盘点击在窗口外发生，经主进程下发到本窗口；转发后由既有菜单动作
 * 处理链路统一分发，避免另建一套动作分支。
 */
export const usePetTrayAction = (): void => {
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on<PetTrayActionPayload>(
      PET_TRAY_ACTION_CHANNEL,
      (payload) => {
        if (!payload || (payload.action !== 'sleep' && payload.action !== 'home')) {
          return;
        }
        /** 菜单动作负载（复用既有分发总线） */
        const detail: PetMenuActionDetail = {
          action: payload.action,
          petId: payload.petId || 'main',
        };
        window.dispatchEvent(new CustomEvent<PetMenuActionDetail>(PET_MENU_ACTION_EVENT, { detail }));
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, []);
};
