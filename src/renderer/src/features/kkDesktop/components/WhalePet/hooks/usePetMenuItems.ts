/**
 * usePetMenuItems — 第三方菜单项推送订阅（pet:menu-items 通道）。
 *
 * 主进程 Task 17 petApi 注册端落地前无推送，「更多」区为空属预期（不 mock）；
 * 推送到达即整表覆盖（owner 维度整体覆盖语义）。
 */
import { useEffect, useState } from 'react';
import { PET_MENU_ITEMS_EVENT, type PetThirdMenuItem } from '../petMenuModel';

/**
 * 订阅主进程第三方菜单项推送（渲染层菜单「更多」区数据源）
 * @returns 第三方菜单项列表（无推送时为空数组）
 */
export const usePetMenuItems = (): PetThirdMenuItem[] => {
  /** 第三方菜单项列表 */
  const [items, setItems] = useState<PetThirdMenuItem[]>([]);

  /** 挂载订阅 pet:menu-items 推送（整表覆盖），卸载解绑 */
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on<PetThirdMenuItem[]>(
      PET_MENU_ITEMS_EVENT,
      (payload) => {
        setItems(Array.isArray(payload) ? payload : []);
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, []);

  return items;
};
