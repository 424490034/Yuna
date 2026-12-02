/**
 * petApiMenu — 第三方菜单项注册表与点击事件队列。
 *
 * 注册方按 owner 整体覆盖自己的菜单项；推送整表给桌宠窗渲染「更多」区，
 * 用户点击经 pet:menu-click 上报入队，注册方按 owner 长轮询读取即消费。
 */
import { sendPetApiChannel } from './petApiEventBridge';

/** 第三方菜单项（与渲染层推送负载同形） */
export interface PetApiMenuItem {
  /** 注册方唯一标识 */
  owner: string;
  /** 展示文案 */
  label: string;
}

/** 菜单点击事件 */
export interface PetApiMenuClickEvent {
  /** 注册方唯一标识 */
  owner: string;
  /** 展示文案 */
  label: string;
  /** 触发实例 id */
  petId: string;
  /** 点击时间（毫秒） */
  at: number;
}

/** 渲染层第三方菜单项推送通道（与渲染层订阅一致） */
export const PET_MENU_ITEMS_CHANNEL = 'pet:menu-items';

/** 单 owner 待消费事件上限（防注册方不消费导致无界增长） */
const MAX_QUEUE_PER_OWNER = 100;

/** 单 owner 菜单项条数上限（防注册表无界增长撑爆「更多」菜单） */
const MAX_ITEMS_PER_OWNER = 20;

/** 单条菜单文案长度上限（字符；超长截断防渲染异常） */
const MAX_LABEL_LENGTH = 32;

/** owner → 菜单项清单 */
const registry = new Map<string, PetApiMenuItem[]>();

/** owner → 待消费点击事件队列 */
const queues = new Map<string, PetApiMenuClickEvent[]>();

/** owner → 长轮询等待者 */
const waiters = new Map<string, Set<() => void>>();

/** 展平注册表为推送负载（按注册顺序） */
const flatten = (): PetApiMenuItem[] => {
  /** 输出清单 */
  const out: PetApiMenuItem[] = [];
  for (const items of registry.values()) {
    out.push(...items);
  }
  return out;
};

/** 推送整表到桌宠窗 */
const pushMenuItems = (): void => {
  sendPetApiChannel(PET_MENU_ITEMS_CHANNEL, flatten());
};

/**
 * 注册某 owner 的菜单项（整体覆盖）
 * @param owner 注册方唯一标识
 * @param labels 展示文案清单
 */
export function registerPetApiMenu(owner: string, labels: string[]): void {
  /** 归一化 owner */
  const key = owner.trim();
  if (!key) {
    return;
  }
  // info 去重截断：单条超长截断、条数超限丢弃多余（保持声明顺序）
  const unique = Array.from(
    new Set(
      labels
        .map((label) => label.trim().slice(0, MAX_LABEL_LENGTH))
        .filter(Boolean),
    ),
  ).slice(0, MAX_ITEMS_PER_OWNER);
  if (unique.length === 0) {
    registry.delete(key);
  } else {
    registry.set(
      key,
      unique.map((label) => ({ owner: key, label })),
    );
  }
  pushMenuItems();
}

/**
 * 清除某 owner 的菜单项（幂等）
 * @param owner 注册方唯一标识
 */
export function clearPetApiMenu(owner: string): void {
  /** 归一化 owner */
  const key = owner.trim();
  if (!key) {
    return;
  }
  registry.delete(key);
  pushMenuItems();
}

/**
 * 上报一次菜单点击（渲染层 pet:menu-click 转调）
 * @param event 点击事件（不含时间戳）
 */
export function pushPetApiMenuClick(event: Omit<PetApiMenuClickEvent, 'at'>): void {
  /** 归一化 owner */
  const owner = event.owner.trim();
  if (!owner || !event.label) {
    return;
  }
  /** 该 owner 队列 */
  const queue = queues.get(owner) ?? [];
  queue.push({ ...event, owner, at: Date.now() });
  // info 超限丢弃最早事件，保留最近点击
  if (queue.length > MAX_QUEUE_PER_OWNER) {
    queue.splice(0, queue.length - MAX_QUEUE_PER_OWNER);
  }
  queues.set(owner, queue);
  /** 该 owner 等待者 */
  const pending = waiters.get(owner);
  if (pending) {
    for (const finish of pending) {
      finish();
    }
    pending.clear();
  }
}

/**
 * 读取并消费某 owner 的点击事件
 * @param owner 注册方唯一标识
 * @returns 本次读取到的事件（读取后即清空）
 */
export function drainPetApiMenuEvents(owner: string): PetApiMenuClickEvent[] {
  /** 归一化 owner */
  const key = owner.trim();
  if (!key) {
    return [];
  }
  /** 该 owner 队列 */
  const queue = queues.get(key);
  if (!queue || queue.length === 0) {
    return [];
  }
  queues.delete(key);
  return queue;
}

/**
 * 长轮询等待某 owner 的点击事件（已有事件立即返回）
 * @param owner 注册方唯一标识
 * @param timeoutMs 等待上限（毫秒）
 * @returns 本次读到的事件
 */
export function waitPetApiMenuEvents(
  owner: string,
  timeoutMs: number,
): Promise<PetApiMenuClickEvent[]> {
  /** 归一化 owner */
  const key = owner.trim();
  if (!key) {
    return Promise.resolve([]);
  }
  /** 已有事件直接返回 */
  const drained = drainPetApiMenuEvents(key);
  if (drained.length > 0) {
    return Promise.resolve(drained);
  }
  return new Promise((resolve) => {
    /** 完成标记（防唤醒与超时重复 resolve） */
    let done = false;
    /** 完成器 */
    const finish = (): void => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(timer);
      waiters.get(key)?.delete(finish);
      resolve(drainPetApiMenuEvents(key));
    };
    /** 超时定时器 */
    const timer = setTimeout(finish, Math.max(0, timeoutMs));
    /** 该 owner 等待者集合 */
    const pending = waiters.get(key) ?? new Set<() => void>();
    pending.add(finish);
    waiters.set(key, pending);
  });
}

/** 读取注册表快照（单测与调试用） */
export const getPetApiMenuItems = (): PetApiMenuItem[] => flatten();

/** 重置注册表与队列（单测隔离用） */
export function resetPetApiMenu(): void {
  registry.clear();
  queues.clear();
  for (const pending of waiters.values()) {
    for (const finish of pending) {
      finish();
    }
  }
  waiters.clear();
}
