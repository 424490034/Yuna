// info 设置变更域广播：一次 set 只发一条消息，携带变更域集合、窗口集合与版本补丁，避免按窗重复 IPC
import {
  broadcastToYunaWindows,
  listYunaWindowIds,
  YUNA_SHELL_SETTINGS_CHANGED_CHANNEL,
} from '../../../routerWin/ide/yunaAppWindow';
import { readIdeIdentityForWindow } from './workspaceWindowRoots';

/** 广播目标窗口解析可选的写入作用域信息 */
export type SettingsChangeBroadcastOptions = {
  /** 写入后的全量版本号（接收端据此丢弃陈旧/乱序补丁） */
  version?: number;
  /** 各设置域版本快照（接收端可按域判断陈旧） */
  versions?: Record<string, number>;
  /** 本次写入的设置补丁（仅含变更域，接收端本地合并回显） */
  patch?: Record<string, unknown>;
  /** 触发写入的窗口 id（工作区作用域下保留同窗投递） */
  originWinId?: string;
  /** 写入作用域（workspace 时仅投递同工作区身份窗口） */
  scope?: 'global' | 'workspace';
  /** 工作区身份键（scope=workspace 时用于筛选目标窗口） */
  identity?: string | null;
  /** 显式目标窗口集合（缺省按作用域解析） */
  winIds?: readonly string[];
};

/**
 * 解析设置变更广播的目标窗口集合：
 * - 显式 winIds 优先；
 * - workspace 作用域仅投递同身份窗口 + 发起窗口（跨工作区窗口无需刷新）；
 * - global 作用域投递全部存活 yuna 窗口。
 */
export function resolveSettingsChangeWinIds(
  options?: SettingsChangeBroadcastOptions,
): string[] {
  if (options?.winIds) {
    return [...options.winIds];
  }
  const all = listYunaWindowIds();
  if (options?.scope === 'workspace' && options.identity) {
    const identity = options.identity;
    return all.filter(
      (winId) => winId === options.originWinId || readIdeIdentityForWindow(winId) === identity,
    );
  }
  return all;
}

/**
 * 广播一次设置变更：携带变更域集合（除 ui）、目标窗口、版本与补丁。
 * path 兼容旧消费方：单域时填充该域，多域时置空串（旧消费方据此走全量回退）。
 */
export function broadcastSettingsDomainsChanged(
  domains: readonly string[],
  options?: SettingsChangeBroadcastOptions,
): void {
  if (domains.length === 0) {
    return;
  }
  const winIds = resolveSettingsChangeWinIds(options);
  const version = options?.version;
  const patch = options?.patch;
  broadcastToYunaWindows(
    YUNA_SHELL_SETTINGS_CHANGED_CHANNEL,
    {
      path: domains.length === 1 ? domains[0] : '',
      domains: [...domains],
      winIds,
      ...(typeof version === 'number' ? { version } : {}),
      ...(options?.versions ? { versions: options.versions } : {}),
      ...(patch ? { patch } : {}),
      ...(options?.originWinId ? { originWinId: options.originWinId } : {}),
      ...(options?.scope ? { scope: options.scope } : {}),
    },
    { winIds: new Set(winIds) },
  );
}
