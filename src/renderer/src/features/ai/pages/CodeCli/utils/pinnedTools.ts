// info 编码 CLI 快捷固定与深链工具（固定项持久化 + URL 参数读取）
// info 固定项属于界面偏好，存 localStorage（键前缀与仓库既有 yuanx:* 范式一致）

import { CLI_TOOL_IDS } from '../constants/cliTools';

// info 固定项存储键（与 IDE 设置面板共用，跨窗口一致）
export const PINNED_TOOLS_STORAGE_KEY = 'yuanx:code-cli:pinned-tools';

// info 深链参数名（`?tool=<id>`）
export const TOOL_QUERY_KEY = 'tool';

/** 读取固定项列表（去重、仅字符串、忽略非法 JSON） */
export function readPinnedTools(): string[] {
  try {
    const raw = window.localStorage.getItem(PINNED_TOOLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const unique: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string' || !item) continue;
      if (!unique.includes(item)) unique.push(item);
    }
    return unique;
  } catch {
    return [];
  }
}

/** 写入固定项列表（去重后落盘，失败静默） */
export function writePinnedTools(tools: readonly string[]): void {
  try {
    const unique: string[] = [];
    for (const item of tools) {
      if (typeof item === 'string' && item && !unique.includes(item)) unique.push(item);
    }
    window.localStorage.setItem(PINNED_TOOLS_STORAGE_KEY, JSON.stringify(unique));
  } catch {
    // info 存储不可用（隐私模式/配额）时保持内存态
  }
}

/** 切换单个工具的固定状态（返回新列表，不修改入参） */
export function togglePinnedTool(current: readonly string[], tool: string): string[] {
  return current.includes(tool)
    ? current.filter((item) => item !== tool)
    : [...current, tool];
}

/** 从 URL 读取工具 id：先 search 段、后 hash 段，未命中返回空串 */
export function readToolIdFromUrl(): string {
  try {
    const fromSearch = new URLSearchParams(window.location.search).get(TOOL_QUERY_KEY);
    if (fromSearch) return fromSearch;
    const hash = window.location.hash;
    const queryIndex = hash.indexOf('?');
    if (queryIndex >= 0) {
      return new URLSearchParams(hash.slice(queryIndex + 1)).get(TOOL_QUERY_KEY) ?? '';
    }
  } catch {
    // info location 不可用时视为无深链
  }
  return '';
}

/** 深链工具 id 是否为内置工具（自定义工具由调用方在配置加载后判定） */
export function isBuiltinToolId(toolId: string): boolean {
  return CLI_TOOL_IDS.includes(toolId);
}
