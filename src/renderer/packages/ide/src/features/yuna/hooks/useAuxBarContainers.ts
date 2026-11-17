/**
 * useAuxBarContainers — auxbar 容器状态（活动容器/宽度/显隐持久化）。
 *
 * 官方语义（auxiliaryBarPart.ts）：activepanelid 持久化 + 宽度拖拽持久化 + 显隐 toggle。
 * 状态放在模块级单例并通过 useSyncExternalStore 订阅：宿主与活动栏菜单共用同一份状态，
 * 活动栏「移动到辅助侧栏」可直接打开对应容器。
 */

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { readLocal, writeLocal } from '../utils/localStore';
import {
  AUX_BAR_ACTIVE_KEY,
  AUX_BAR_WIDTH_KEY,
  AUX_BAR_VISIBLE_KEY,
  AUX_BAR_MIN_WIDTH,
  AUX_BAR_DEFAULT_WIDTH,
  getAuxViewContainers,
} from '../components/auxbar/auxViewContainerRegistry';

/** auxbar 共享状态快照 */
interface AuxBarSnapshot {
  /** 活动容器 id */
  activeContainerId: string | null;
  /** auxbar 宽度（px） */
  width: number;
  /** 是否可见 */
  visible: boolean;
}

/** 读取持久化的活动容器 id（缺省取第一个容器） */
function readActiveContainerId(): string | null {
  return readLocal(AUX_BAR_ACTIVE_KEY) ?? getAuxViewContainers()[0]?.id ?? null;
}

/** 读取持久化宽度（非法值回落默认） */
function readAuxBarWidth(): number {
  const raw = readLocal(AUX_BAR_WIDTH_KEY);
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= AUX_BAR_MIN_WIDTH) {
    return raw;
  }
  return AUX_BAR_DEFAULT_WIDTH;
}

/** 读取持久化显隐（缺省隐藏：辅助侧栏仅在显式打开/扩展视图注册后出现） */
function readAuxBarVisible(): boolean {
  return readLocal<boolean>(AUX_BAR_VISIBLE_KEY, false) === true;
}

/** 单例状态（首个订阅者初始化） */
let snapshot: AuxBarSnapshot | null = null;

/** 状态变更监听集合 */
const listeners = new Set<() => void>();

/** 取当前状态快照（惰性初始化） */
function getSnapshot(): AuxBarSnapshot {
  if (!snapshot) {
    snapshot = {
      activeContainerId: readActiveContainerId(),
      width: readAuxBarWidth(),
      visible: readAuxBarVisible(),
    };
  }
  return snapshot;
}

/** 合并更新状态并通知订阅者 */
function patchSnapshot(patch: Partial<AuxBarSnapshot>): void {
  snapshot = { ...getSnapshot(), ...patch };
  for (const listener of listeners) {
    listener();
  }
}

/** 订阅状态变化 */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** auxbar 状态 hook 返回值 */
export interface AuxBarState {
  /** 全部已注册容器 */
  containers: ReturnType<typeof getAuxViewContainers>;
  /** 活动容器 id */
  activeContainerId: string | null;
  /** 切换活动容器（持久化） */
  setActiveContainerId: (id: string) => void;
  /** auxbar 宽度（px） */
  width: number;
  /** 设置宽度（持久化；低于最小宽度取最小值） */
  setWidth: (px: number) => void;
  /** 是否可见 */
  visible: boolean;
  /** 显隐 toggle（持久化） */
  toggleVisible: () => void;
  /** 打开指定容器（显示 + 激活；活动栏 Move To 辅助侧栏联动入口） */
  openContainer: (id: string) => void;
}

/** auxbar 容器状态（活动/宽度/显隐三项持久化；多组件共享同一状态） */
export function useAuxBarContainers(): AuxBarState {
  // 共享状态快照（活动容器 / 宽度 / 显隐）
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  // 容器快照（注册表为模块级静态，挂载时取一次）
  const containers = useMemo(() => getAuxViewContainers(), []);

  /** 切换活动容器 */
  const setActiveContainerId = useCallback((id: string) => {
    writeLocal(AUX_BAR_ACTIVE_KEY, id);
    patchSnapshot({ activeContainerId: id });
  }, []);

  /** 设置宽度（钳制最小值后持久化） */
  const setWidth = useCallback((px: number) => {
    const next = Math.max(AUX_BAR_MIN_WIDTH, Math.round(px));
    writeLocal(AUX_BAR_WIDTH_KEY, next);
    patchSnapshot({ width: next });
  }, []);

  /** 显隐切换 */
  const toggleVisible = useCallback(() => {
    const next = !getSnapshot().visible;
    writeLocal(AUX_BAR_VISIBLE_KEY, next);
    patchSnapshot({ visible: next });
  }, []);

  /** 打开容器（显示 + 激活；活动栏 Move To 语义） */
  const openContainer = useCallback((id: string) => {
    writeLocal(AUX_BAR_VISIBLE_KEY, true);
    writeLocal(AUX_BAR_ACTIVE_KEY, id);
    patchSnapshot({ visible: true, activeContainerId: id });
  }, []);

  return {
    containers,
    activeContainerId: state.activeContainerId,
    setActiveContainerId,
    width: state.width,
    setWidth,
    visible: state.visible,
    toggleVisible,
    openContainer,
  };
}
/**
 * 打开指定辅助侧栏容器（显示 + 激活；扩展视图注册时调用，使视图可被发现）。
 * 与 hook 内 openContainer 同一状态源（模块级快照 + 持久化）。
 */
export function openIdeAuxContainer(id: string): void {
  writeLocal(AUX_BAR_VISIBLE_KEY, true);
  writeLocal(AUX_BAR_ACTIVE_KEY, id);
  patchSnapshot({ visible: true, activeContainerId: id });
}
