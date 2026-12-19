/**
 * dshSettingsShellStore — 官方 settings shell store seat 的宿主实现。
 *
 * 官方契约（dsh-connect-workbuddy/trae 从发行宿主 0.1.7-rc.1 实读确认）：
 * `@deepseek-ai/dsh-client-ui-settings-general` 把 settings shell 的公共状态句柄
 * 以 store seat 形态注册进 `sidebar.settings` 槽，插件经公共面读取驱动设置导航：
 *
 *     defineStore({
 *       init: () => ({ open: false, activeId: void 0 }),
 *       actions: {
 *         open:        (d) => { d.open = true },
 *         close:       (d) => { d.open = false; d.activeId = void 0 },
 *         select:      (d, id) => { d.activeId = id },
 *         openSection: (d, id) => { d.activeId = id; d.open = true },
 *       },
 *     })
 *     ctx.slots.register({ name: 'sidebar.settings', store: shellStore, … })
 *
 * 插件读取路径（两插件相同 openThroughStoreSeat）：
 *   `ctx.slots.entries('sidebar.settings')[0].store.create().actions.openSection(id)`
 *
 * `create()` 钉住唯一存活实例（官方注释原文：a bare handle would mint a FRESH
 * instance per create() call — a private copy whose openSection moves a dialog
 * nobody renders），否则插件写的是没人渲染的私有副本。
 *
 * 消费面：StoreInstanceLike（getSnapshot/subscribe/actions，同 dsh-client-ui-slots
 * renderer.ts 契约）。宿主设置 UI 经 useSyncExternalStore 订阅 openSection 落点。
 */

/** settings shell 快照（官方 init 形态） */
export interface DshSettingsShellSnapshot {
  /** 设置面板是否展开 */
  open: boolean;
  /** 当前分区 id（官方 activeId；void 0 语义折算 null） */
  activeId: string | null;
}

/** settings shell 动作集（官方四 shell mutations） */
export interface DshSettingsShellActions {
  /** 展开设置面板 */
  open(): void;
  /** 收起设置面板并清空分区选择 */
  close(): void;
  /** 仅切换分区选择（不改展开态） */
  select(id: string): void;
  /** 展开设置面板并落到指定分区（openSection = activeId + open 一步到位） */
  openSection(id: string): void;
}

/** settings shell 存活实例（官方 pinned instance） */
export interface DshSettingsShellInstance {
  getSnapshot(): DshSettingsShellSnapshot;
  subscribe(listener: () => void): () => void;
  readonly actions: DshSettingsShellActions;
}

/** settings shell store seat（登记进 sidebar.settings 槽的 store 声明面） */
export interface DshSettingsShellSeat {
  /** 取唯一存活实例（官方 create: () => shellInstance 钉住语义） */
  create(): DshSettingsShellInstance;
  /** 快照直读（宿主 UI uSES getSnapshot 消费） */
  getSnapshot(): DshSettingsShellSnapshot;
  /** 快照订阅（uSES subscribe 消费） */
  subscribe(listener: () => void): () => void;
}

/** 存活快照（模块级单例：全进程唯一 settings shell 状态） */
let snapshot: DshSettingsShellSnapshot = { open: false, activeId: null };

/** 订阅者集合 */
const listeners = new Set<() => void>();

/** 就地变更快照并广播（官方 defineStore draft 语义：actions 直接改 draft） */
function mutate(next: Partial<DshSettingsShellSnapshot>): void {
  snapshot = { ...snapshot, ...next };
  for (const listener of listeners) {
    listener();
  }
}

/** 唯一存活实例（create() 钉住语义） */
const liveInstance: DshSettingsShellInstance = {
  getSnapshot: () => snapshot,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  actions: {
    open: () => {
      mutate({ open: true });
    },
    close: () => {
      mutate({ open: false, activeId: null });
    },
    select: (id: string) => {
      mutate({ activeId: id });
    },
    openSection: (id: string) => {
      mutate({ activeId: id, open: true });
    },
  },
};

/** store seat（官方 shellStore 形态：handle 覆写 create 钉住唯一实例；快照面直通） */
const storeSeat: DshSettingsShellSeat = {
  create: () => liveInstance,
  getSnapshot: () => snapshot,
  subscribe: (listener: () => void) => liveInstance.subscribe(listener),
};

/**
 * 读取 settings shell store seat（宿主登记进 sidebar.settings 槽的条目 store 字段）
 *
 * @returns store seat（含钉住的存活实例与可订阅快照）
 */
export function getDshSettingsShellStore(): DshSettingsShellSeat {
  return storeSeat;
}

/**
 * 重置 settings shell 状态（测试用；运行时 shell 状态随页面生命周期）
 */
export function resetDshSettingsShellForTest(): void {
  snapshot = { open: false, activeId: null };
  listeners.clear();
}
