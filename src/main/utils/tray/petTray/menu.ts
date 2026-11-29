/** 桌宠托盘菜单动作 id */
export type PetTrayMenuActionId = 'toggleVisible' | 'toggleSleep' | 'home' | 'quit';

/** 托盘菜单节点（纯数据；分隔项无动作，便于脱离 Electron 单测） */
export type PetTrayMenuNode =
  | { kind: 'separator' }
  | { kind: 'item'; id: PetTrayMenuActionId; label: string };

/** 菜单构建入参（按桌宠当前状态切换文案） */
export type PetTrayMenuState = {
  /** 桌宠窗口当前是否可见 */
  visible: boolean;
  /** 主实例是否睡觉中 */
  sleeping: boolean;
};

/** 托盘下发动作（复用渲染层菜单动作语义；频道见 IpcMainKey.PetTrayAction） */
export type PetTrayActionPayload = {
  /** 动作 id（sleep=睡觉/起来切换；home=回到原位） */
  action: 'sleep' | 'home';
  /** 目标实例 id */
  petId: string;
};

/**
 * 构建桌宠托盘菜单节点列表（纯函数）
 * 顺序：显示/隐藏 → 分隔 → 睡觉/起来 → 回到原位 → 分隔 → 退出桌宠
 */
export const buildPetTrayMenuItems = ({
  visible,
  sleeping,
}: PetTrayMenuState): PetTrayMenuNode[] => [
  { kind: 'item', id: 'toggleVisible', label: visible ? '隐藏桌宠' : '显示桌宠' },
  { kind: 'separator' },
  { kind: 'item', id: 'toggleSleep', label: sleeping ? '起来' : '睡觉' },
  { kind: 'item', id: 'home', label: '回到原位' },
  { kind: 'separator' },
  { kind: 'item', id: 'quit', label: '退出桌宠' },
];
