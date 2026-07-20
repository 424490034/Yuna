// info 内置 Agent 编辑覆盖层
// info 提供内置 Agent 的可编辑持久化方案：
//   - 基线配置在 builtinRegistry.ts 中定义（只读）
//   - 用户编辑时只保存 diff 到 builtinAgentOverrides.json
//   - 运行时合并基线 + 覆盖

import { app } from 'electron';
import { join } from 'path';
import { readFile, writeFile, mkdir } from 'fs/promises';
import type { AgentConfig } from './types';
import { BUILTIN_SUBAGENTS } from './builtinRegistry';
import { aiLogger } from '../../../logger';

interface BuiltinOverrideDocument {
  overrides: Record<string, Partial<AgentConfig>>;
}

let overridesCache: Record<string, Partial<AgentConfig>> | null = null;

function getFilePath(): string {
  return join(app.getPath('userData'), 'builtinAgentOverrides.json');
}

// 加载覆盖层（带缓存）
export async function loadOverrides(): Promise<Record<string, Partial<AgentConfig>>> {
  if (overridesCache) return overridesCache;
  try {
    const raw = await readFile(getFilePath(), 'utf-8');
    const doc = JSON.parse(raw) as BuiltinOverrideDocument;
    overridesCache = doc.overrides ?? {};
  } catch {
    overridesCache = {};
  }
  return overridesCache!;
}

// 保存覆盖层到磁盘
export async function saveOverrides(): Promise<void> {
  const dir = app.getPath('userData');
  await mkdir(dir, { recursive: true });
  const doc: BuiltinOverrideDocument = { overrides: overridesCache ?? {} };
  await writeFile(getFilePath(), JSON.stringify(doc, null, 2), 'utf-8');
}

// 获取指定内置 Agent 的覆盖值
export function getOverride(id: string): Partial<AgentConfig> | null {
  if (overridesCache === null) {
    return null;
  }
  return overridesCache[id] ?? null;
}

// 设置指定内置 Agent 的覆盖值（合并写入）
export async function setOverride(id: string, patch: Partial<AgentConfig>): Promise<void> {
  await loadOverrides();
  overridesCache![id] = { ...(overridesCache![id] ?? {}), ...patch };
  await saveOverrides();
}

// 清除指定内置 Agent 的覆盖值
export async function clearOverride(id: string): Promise<void> {
  await loadOverrides();
  delete overridesCache![id];
  await saveOverrides();
}

// 获取合并后的配置（builtin 基线 + override 覆盖）
export function getMergedConfig(id: string): AgentConfig | null {
  if (overridesCache === null) {
    aiLogger.warn('[builtinOverride] 覆盖层缓存未初始化，请先调用 loadOverrides()');
    return null;
  }
  const builtin = BUILTIN_SUBAGENTS.find((a) => a.id === id);
  if (!builtin) return null;
  const override = overridesCache[id];
  return override ? { ...builtin, ...override } : builtin;
}