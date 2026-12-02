// info 编码 CLI store 快照发布器（逐切片同值复用 + 单工具缓存重建）
// info 从 store 主体拆出保证单文件行数达标；发布器不感知订阅者，通知由 store 主体负责
import type { CodeCliConfigs, CodeCliToolState } from '../../../../../../../../../shared/types/codeCli';
import type { VersionStatus } from '../types';
import {
  deepEqualJson,
  sameGateway,
  sameManaged,
  sameMeta,
  sameSidebarTools,
  sameStringSet,
  sameToolState,
  shallowEqualRecord,
} from './codeCliStable';
import type {
  CodeCliSnapshot,
  CodeCliToolBusySlice,
} from './codeCliStoreTypes';

// info 单工具安装错误
interface ToolInstallError {
  // info 工具 id
  toolId: string;
  // info 错误文案
  message: string;
}

// info 单工具切片缓存
export interface CodeCliStoreCaches {
  // info 配置切片
  toolConfigs: Map<string, CodeCliToolState>;
  // info 版本状态切片
  toolStatuses: Map<string, VersionStatus>;
  // info 忙态切片
  toolBusy: Map<string, CodeCliToolBusySlice>;
  // info 安装错误切片
  toolErrors: Map<string, string>;
}

// info 发布器状态（当前快照 + 缓存）
export interface CodeCliPublishState {
  // info 当前稳定快照
  current: CodeCliSnapshot | null;
  // info 单工具缓存
  caches: CodeCliStoreCaches;
}

/** 创建快照发布器（返回是否有切片变化） */
export function createSnapshotPublisher(
  state: CodeCliPublishState,
): (next: CodeCliSnapshot) => boolean {
  // info 配置引用变化时重建单工具缓存（内容相同则复用旧引用）
  const rebuildConfigs = (nextConfigs: CodeCliConfigs): void => {
    const prevConfigs = state.current?.configs;
    const ids = new Set([...Object.keys(prevConfigs ?? {}), ...Object.keys(nextConfigs)]);
    for (const id of ids) {
      const nextState = nextConfigs[id];
      if (!nextState) {
        state.caches.toolConfigs.delete(id);
        continue;
      }
      const prevState = prevConfigs?.[id];
      state.caches.toolConfigs.set(
        id,
        prevState && sameToolState(prevState, nextState) ? prevState : nextState,
      );
    }
  };

  // info 版本状态引用变化时重建单工具缓存
  const rebuildStatuses = (nextStatuses: Record<string, VersionStatus>): void => {
    const prevStatuses = state.current?.statuses ?? {};
    const ids = new Set([...Object.keys(prevStatuses), ...Object.keys(nextStatuses)]);
    for (const id of ids) {
      const nextStatus = nextStatuses[id];
      if (!nextStatus) {
        state.caches.toolStatuses.delete(id);
        continue;
      }
      const prevStatus = prevStatuses[id];
      state.caches.toolStatuses.set(
        id,
        prevStatus && deepEqualJson(prevStatus, nextStatus) ? prevStatus : nextStatus,
      );
    }
  };

  // info 忙态集合引用变化时重建单工具缓存
  const rebuildBusy = (
    installing: ReadonlySet<string>,
    upgrading: ReadonlySet<string>,
    prevInstalling: ReadonlySet<string>,
    prevUpgrading: ReadonlySet<string>,
  ): void => {
    const ids = new Set([...prevInstalling, ...prevUpgrading, ...installing, ...upgrading]);
    for (const id of ids) {
      const next: CodeCliToolBusySlice = {
        installing: installing.has(id),
        upgrading: upgrading.has(id),
      };
      const prev = state.caches.toolBusy.get(id);
      if (prev && prev.installing === next.installing && prev.upgrading === next.upgrading) {
        continue;
      }
      state.caches.toolBusy.set(id, next);
    }
  };

  // info 安装错误引用变化时重建单工具缓存
  const rebuildErrors = (nextError: ToolInstallError | undefined): void => {
    if (!nextError) {
      state.caches.toolErrors.clear();
      return;
    }
    if (state.caches.toolErrors.get(nextError.toolId) === nextError.message) return;
    state.caches.toolErrors.clear();
    state.caches.toolErrors.set(nextError.toolId, nextError.message);
  };

  return (next: CodeCliSnapshot): boolean => {
    const prev = state.current;
    // info 配置（同值复用旧引用）
    const stableConfigs = prev && deepEqualJson(prev.configs, next.configs) ? prev.configs : next.configs;
    if (!prev || stableConfigs !== prev.configs) rebuildConfigs(stableConfigs);
    // info 版本状态
    const stableStatuses =
      prev && deepEqualJson(prev.statuses, next.statuses) ? prev.statuses : next.statuses;
    if (!prev || stableStatuses !== prev.statuses) rebuildStatuses(stableStatuses);
    // info 安装/升级集合
    const stableInstalling =
      prev && sameStringSet(prev.installing, next.installing) ? prev.installing : next.installing;
    const stableUpgrading =
      prev && sameStringSet(prev.upgrading, next.upgrading) ? prev.upgrading : next.upgrading;
    if (!prev || stableInstalling !== prev.installing || stableUpgrading !== prev.upgrading) {
      rebuildBusy(
        stableInstalling,
        stableUpgrading,
        prev?.installing ?? new Set(),
        prev?.upgrading ?? new Set(),
      );
    }
    // info 安装错误
    const nextError = next.installError;
    const sameError =
      prev?.installError?.toolId === nextError?.toolId &&
      prev?.installError?.message === nextError?.message;
    const stableError = sameError ? prev?.installError : nextError;
    if (!sameError) rebuildErrors(stableError);
    // info 其余切片同值复用
    const stableAccounts = prev && deepEqualJson(prev.accounts, next.accounts) ? prev.accounts : next.accounts;
    const stableCustomTools =
      prev && deepEqualJson(prev.customTools, next.customTools) ? prev.customTools : next.customTools;
    const stableMeta = prev && sameMeta(prev.meta, next.meta) ? prev.meta : next.meta;
    const stableGateway = prev && sameGateway(prev.gateway, next.gateway) ? prev.gateway : next.gateway;
    const stableDsh = prev && sameManaged(prev.dsh, next.dsh) ? prev.dsh : next.dsh;
    const stableHermes = prev && sameManaged(prev.hermes, next.hermes) ? prev.hermes : next.hermes;
    const stableSidebar =
      prev && sameSidebarTools(prev.sidebarTools, next.sidebarTools)
        ? prev.sidebarTools
        : next.sidebarTools;
    const stableSummaries =
      prev && shallowEqualRecord(prev.providerSummaries, next.providerSummaries)
        ? prev.providerSummaries
        : next.providerSummaries;
    // info 组装稳定快照
    const stable: CodeCliSnapshot = {
      configs: stableConfigs,
      accounts: stableAccounts,
      statuses: stableStatuses,
      installing: stableInstalling,
      upgrading: stableUpgrading,
      installError: stableError,
      customTools: stableCustomTools,
      meta: stableMeta,
      gateway: stableGateway,
      dsh: stableDsh,
      hermes: stableHermes,
      sidebarTools: stableSidebar,
      providerSummaries: stableSummaries,
      actions: next.actions,
    };
    // info 逐字段判断是否有变化
    if (
      prev &&
      prev.configs === stable.configs &&
      prev.accounts === stable.accounts &&
      prev.statuses === stable.statuses &&
      prev.installing === stable.installing &&
      prev.upgrading === stable.upgrading &&
      prev.installError === stable.installError &&
      prev.customTools === stable.customTools &&
      prev.meta === stable.meta &&
      prev.gateway === stable.gateway &&
      prev.dsh === stable.dsh &&
      prev.hermes === stable.hermes &&
      prev.sidebarTools === stable.sidebarTools &&
      prev.providerSummaries === stable.providerSummaries &&
      prev.actions === stable.actions
    ) {
      return false;
    }
    state.current = stable;
    return true;
  };
}
