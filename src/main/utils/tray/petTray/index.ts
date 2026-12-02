import { Menu, Tray } from 'electron';
import { RESOURCES_PATH_ICON } from '../../../config/config';
import { aiLogger } from '../../logger';
import {
  buildPetTrayMenuItems,
  type PetTrayActionPayload,
  type PetTrayMenuActionId,
  type PetTrayMenuNode,
} from './menu';

/** 桌宠托盘宿主端口（由桌宠窗口模块注入，避免与窗口模块循环依赖） */
export interface PetTrayHost {
  /** 桌宠窗口当前是否可见 */
  getVisible: () => boolean;
  /** 主实例是否睡觉中 */
  getSleeping: () => boolean;
  /** 主实例 id */
  getPetId: () => string;
  /** 显示桌宠窗口（不存在则创建） */
  show: () => void;
  /** 隐藏桌宠窗口 */
  hide: () => void;
  /** 彻底销毁桌宠窗口 */
  close: () => void;
  /** 向桌宠窗口推送菜单动作（负载与渲染层 pet-menu:action 同形） */
  sendAction: (payload: PetTrayActionPayload) => void;
}

/** 当前托盘实例 */
let tray: Tray | null = null;

/** 宿主端口（桌宠窗口创建时注入） */
let host: PetTrayHost | null = null;

/** 上一版菜单状态签名（贴/藏/睡任一变化才重建，避免高频上报反复构建菜单） */
let menuSignature = '';

/** 托盘存活判定 */
const isAlive = (): boolean => !!tray && !tray.isDestroyed();

/** 菜单动作分发 */
const handleMenuAction = (id: PetTrayMenuActionId): void => {
  if (!host) {
    return;
  }
  if (id === 'toggleVisible') {
    if (host.getVisible()) {
      host.hide();
    } else {
      host.show();
    }
    refreshPetTrayMenu();
    return;
  }
  if (id === 'toggleSleep') {
    // 睡觉与起来共用同一动作，由桌宠窗口按当前状态切换
    host.sendAction({ action: 'sleep', petId: host.getPetId() });
    return;
  }
  if (id === 'home') {
    host.sendAction({ action: 'home', petId: host.getPetId() });
    return;
  }
  if (id === 'quit') {
    host.close();
  }
};

/** 把纯数据菜单节点转换为 Electron 菜单项 */
const toMenuItem = (
  node: PetTrayMenuNode,
): Electron.MenuItemConstructorOptions => {
  if (node.kind === 'separator') {
    return { type: 'separator' };
  }
  return {
    label: node.label,
    click: () => {
      handleMenuAction(node.id);
    },
  };
};

/** 按当前桌宠状态重建菜单并挂到托盘 */
export const refreshPetTrayMenu = (): void => {
  if (!isAlive() || !host) {
    return;
  }
  /** 当前状态签名（可见/睡觉） */
  const nextSignature = `${host.getVisible() ? 1 : 0}:${host.getSleeping() ? 1 : 0}`;
  if (nextSignature === menuSignature) {
    return;
  }
  menuSignature = nextSignature;
  const nodes = buildPetTrayMenuItems({
    visible: host.getVisible(),
    sleeping: host.getSleeping(),
  });
  tray?.setContextMenu(Menu.buildFromTemplate(nodes.map(toMenuItem)));
};

/** 创建桌宠托盘（已存在时仅刷新菜单与宿主端口） */
export const createPetTray = (nextHost: PetTrayHost): void => {
  host = nextHost;
  // 宿主端口可能已更换（窗口重建），清签名强制重建一次菜单
  menuSignature = '';
  if (isAlive()) {
    refreshPetTrayMenu();
    return;
  }
  try {
    tray = new Tray(RESOURCES_PATH_ICON);
  } catch (err) {
    // 图标缺失等异常不应影响桌宠窗口主流程，仅记录日志
    aiLogger.warn(
      `[petTray] 托盘创建失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    tray = null;
    return;
  }
  tray.setToolTip('Yuna 桌面宠物');
  // 左键切换显示/隐藏，与菜单首项语义一致（宠物被遮挡或隐藏后仍可唤回）
  tray.on('click', () => {
    handleMenuAction('toggleVisible');
  });
  refreshPetTrayMenu();
};

/** 销毁桌宠托盘（桌宠窗口关闭时调用） */
export const destroyPetTray = (): void => {
  host = null;
  menuSignature = '';
  if (tray && !tray.isDestroyed()) {
    tray.destroy();
  }
  tray = null;
};
