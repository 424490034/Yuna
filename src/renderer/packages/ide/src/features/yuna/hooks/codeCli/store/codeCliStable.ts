// info 编码 CLI store 稳定化工具（同值比较 + 空切片常量）
import type { CodeCliToolState } from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../types/codeCli';
import { EMPTY_TOOL_STATE } from '../panel/useCliPanelPure';
import type { CliToolOption, VersionStatus } from '../types';
import type {
  CodeCliGatewaySlice,
  CodeCliManagedSlice,
  CodeCliMetaSlice,
  CodeCliToolBusySlice,
} from './codeCliStoreTypes';

// info 空工具状态（复用核心层归一化后的默认值）
export { EMPTY_TOOL_STATE };

// info 空版本状态（未收录工具）
export const EMPTY_STATUS: VersionStatus = {
  installed: false,
  current: null,
  latest: null,
  canUpgrade: false,
};

// info 空忙态
export const EMPTY_BUSY: CodeCliToolBusySlice = {
  installing: false,
  upgrading: false,
};

// info 空 gateway 切片（非 OpenClaw 工具使用，引用恒定）
export const EMPTY_GATEWAY: CodeCliGatewaySlice = {
  isRunning: false,
  busy: false,
  openDashboard: () => undefined,
};

// info 空托管服务切片（非对应工具使用，引用恒定）
export const EMPTY_MANAGED: CodeCliManagedSlice = {
  launching: false,
  running: false,
  starting: false,
  stopping: false,
  onLaunch: () => undefined,
  onStop: async () => false,
  onOpenWebUi: async () => undefined,
};

// info 空供应商账户（首次发布前使用）
export const EMPTY_ACCOUNTS: ProviderAccount[] = [];

// info 空侧栏工具（首次发布前使用）
export const EMPTY_SIDEBAR_TOOLS: readonly CliToolOption[] = [];

// info 空供应商摘要（首次发布前使用）
export const EMPTY_SUMMARIES: Record<string, string> = {};

// info 空元信息切片（首次发布前使用）
export const EMPTY_META: CodeCliMetaSlice = {
  models: [],
  modelsLoading: false,
  terminals: [],
  filterProviders: () => [],
  makeModelFilter: () => () => true,
  resolveProviderMeta: (provider) => ({ providerName: provider.label, modelName: undefined }),
};

/** JSON 级深度比较（配置/账户/状态等小对象；失败按不相等处理） */
export function deepEqualJson(a: unknown, b: unknown): boolean {
  // info 引用相同直接相等
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** 字符串集合内容比较 */
export function sameStringSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  // info 长度不同一定不等
  if (a.size !== b.size) return false;
  // info 逐项检查
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}

/** 普通记录（浅层）比较 */
export function shallowEqualRecord(
  a: Record<string, string>,
  b: Record<string, string>,
): boolean {
  // info 引用相同直接相等
  if (a === b) return true;
  // info 键数量不同一定不等
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  // info 逐键比较值
  for (const key of aKeys) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

/** 侧栏工具列表比较（value/label/icon 引用） */
export function sameSidebarTools(
  a: readonly CliToolOption[],
  b: readonly CliToolOption[],
): boolean {
  // info 引用相同直接相等
  if (a === b) return true;
  // info 长度不同一定不等
  if (a.length !== b.length) return false;
  // info 逐项比较
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left.value !== right.value || left.label !== right.label || left.icon !== right.icon) {
      return false;
    }
  }
  return true;
}

/** 元信息切片比较（函数引用 + 模型/终端内容） */
export function sameMeta(a: CodeCliMetaSlice, b: CodeCliMetaSlice): boolean {
  return (
    a.modelsLoading === b.modelsLoading &&
    a.filterProviders === b.filterProviders &&
    a.makeModelFilter === b.makeModelFilter &&
    a.resolveProviderMeta === b.resolveProviderMeta &&
    deepEqualJson(a.models, b.models) &&
    deepEqualJson(a.terminals, b.terminals)
  );
}

/** gateway 切片比较（动作引用 + 状态字段） */
export function sameGateway(a: CodeCliGatewaySlice, b: CodeCliGatewaySlice): boolean {
  return (
    a.isRunning === b.isRunning &&
    a.busy === b.busy &&
    a.openDashboard === b.openDashboard
  );
}

/** 托管服务切片比较（动作引用 + 状态字段） */
export function sameManaged(a: CodeCliManagedSlice, b: CodeCliManagedSlice): boolean {
  return (
    a.launching === b.launching &&
    a.running === b.running &&
    a.starting === b.starting &&
    a.stopping === b.stopping &&
    a.onLaunch === b.onLaunch &&
    a.onStop === b.onStop &&
    a.onOpenWebUi === b.onOpenWebUi
  );
}

/** 单工具状态比较（legacy 归一化前的原始值比较） */
export function sameToolState(a: CodeCliToolState, b: CodeCliToolState): boolean {
  return deepEqualJson(a, b);
}


