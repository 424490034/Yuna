/**
 * mcpStartupSettings — MCP 启动窗口设置读取
 * 设置键沿用 `mcp.startupTimeoutMs`（同时兼容根级点号键与嵌套 `mcp.startupTimeoutMs`），
 * ACP 客户端与内嵌 MCP manager 共用同一份值。
 */

import { StoreStorageKey } from '../../../consts';
import { getIdeYunaSettingsStore } from '../ide/chat/ideYunaSettingsStore';
import { normalizeMcpStartupTimeoutMs } from './mcpStartupCore';

/** 设置键名（设置面板 / 配置文件中的稳定标识） */
export const MCP_STARTUP_TIMEOUT_SETTING_KEY = 'mcp.startupTimeoutMs';

/**
 * 读取设置中的启动窗口毫秒数
 * @returns 合法毫秒数；未配置或非法返回 undefined
 */
export function readMcpStartupTimeoutMsSetting(): number | undefined {
  try {
    const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      return undefined;
    }
    const flat = normalizeMcpStartupTimeoutMs(snapshot[MCP_STARTUP_TIMEOUT_SETTING_KEY]);
    if (flat !== undefined) {
      return flat;
    }
    const mcp = snapshot.mcp;
    if (mcp && typeof mcp === 'object' && !Array.isArray(mcp)) {
      return normalizeMcpStartupTimeoutMs((mcp as Record<string, unknown>).startupTimeoutMs);
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * 归一设置对象中的启动窗口字段（写入前调用）
 * -1 是渲染侧「恢复默认」的显式标记：保留落盘（读侧归一化为 undefined 回落默认 250ms）；
 * 若在写入前删除该键，mergeSettings 浅合并会让磁盘旧值残留，恢复默认永不生效。
 * 其余非法值移除，合法值收敛为整数毫秒；同时清理嵌套域中的坏值
 * @param settings 设置补丁（原地修改）
 */
export function normalizeMcpStartupTimeoutSettings(settings: Record<string, unknown>): void {
  if (Object.prototype.hasOwnProperty.call(settings, MCP_STARTUP_TIMEOUT_SETTING_KEY)) {
    const normalized = normalizeMcpStartupTimeoutSettingValue(settings[MCP_STARTUP_TIMEOUT_SETTING_KEY]);
    if (normalized === undefined) {
      delete settings[MCP_STARTUP_TIMEOUT_SETTING_KEY];
    } else {
      settings[MCP_STARTUP_TIMEOUT_SETTING_KEY] = normalized;
    }
  }
  const mcp = settings.mcp;
  if (!mcp || typeof mcp !== 'object' || Array.isArray(mcp)) {
    return;
  }
  const domain = mcp as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(domain, 'startupTimeoutMs')) {
    return;
  }
  const normalized = normalizeMcpStartupTimeoutSettingValue(domain.startupTimeoutMs);
  if (normalized === undefined) {
    delete domain.startupTimeoutMs;
  } else {
    domain.startupTimeoutMs = normalized;
  }
}

/**
 * 归一单个启动窗口值：-1 保留为「显式默认」标记；其余非法值返回 undefined（删键），合法值收敛整数毫秒
 * @param value 原始值
 * @returns 可落盘的值；不可落盘返回 undefined
 */
function normalizeMcpStartupTimeoutSettingValue(value: unknown): number | undefined {
  if (value === -1) {
    return -1;
  }
  return normalizeMcpStartupTimeoutMs(value);
}
