// info 子智能体持久化层
// info 自定义子智能体配置 → userData/customAgents.json
// info 预置子智能体禁用状态 → userData/subagentSettings.json

import { app } from 'electron';
import { join } from 'path';
import { readFile, writeFile, mkdir } from 'fs/promises';
import type { SubagentConfig } from './types';
import { aiLogger } from '../../../logger';

// info 获取持久化目录（userData）
function getPersistDir(): string {
  return app.getPath('userData');
}

// info 自定义子智能体持久化结构
interface CustomAgentsDocument {
  agents: SubagentConfig[];
}

// info 预置禁用状态持久化结构
interface BuiltinSettingsDocument {
  builtinDisabled: string[];
}

// info 加载全部自定义子智能体（文件不存在或解析失败返回空数组）
export async function loadCustomAgents(): Promise<SubagentConfig[]> {
  try {
    const filePath = join(getPersistDir(), 'customAgents.json');
    const raw = await readFile(filePath, 'utf-8');
    const doc = JSON.parse(raw) as CustomAgentsDocument;
    if (!doc || !Array.isArray(doc.agents)) {
      return [];
    }
    return doc.agents.filter((a) => a && a.id && a.source === 'custom');
  } catch (error) {
    // info 文件不存在视为空，其他错误记录
    aiLogger.info(`[subagentPersistence] 加载自定义子智能体为空: ${String(error)}`);
    return [];
  }
}

// info 保存全部自定义子智能体
export async function saveCustomAgents(agents: SubagentConfig[]): Promise<void> {
  try {
    const persistDir = getPersistDir();
    await mkdir(persistDir, { recursive: true });
    const filePath = join(persistDir, 'customAgents.json');
    const doc: CustomAgentsDocument = { agents };
    await writeFile(filePath, JSON.stringify(doc, null, 2), 'utf-8');
  } catch (error) {
    aiLogger.error(`[subagentPersistence] 保存自定义子智能体失败: ${String(error)}`);
    throw error;
  }
}

// info 加载预置子智能体禁用状态（返回被禁用的 ID 集合）
export async function loadBuiltinDisabled(): Promise<Set<string>> {
  try {
    const filePath = join(getPersistDir(), 'subagentSettings.json');
    const raw = await readFile(filePath, 'utf-8');
    const doc = JSON.parse(raw) as BuiltinSettingsDocument;
    if (!doc || !Array.isArray(doc.builtinDisabled)) {
      return new Set();
    }
    return new Set(doc.builtinDisabled);
  } catch (error) {
    aiLogger.info(`[subagentPersistence] 加载预置禁用状态为空: ${String(error)}`);
    return new Set();
  }
}

// info 保存预置子智能体禁用状态
export async function saveBuiltinDisabled(disabled: Set<string>): Promise<void> {
  try {
    const persistDir = getPersistDir();
    await mkdir(persistDir, { recursive: true });
    const filePath = join(persistDir, 'subagentSettings.json');
    const doc: BuiltinSettingsDocument = { builtinDisabled: Array.from(disabled) };
    await writeFile(filePath, JSON.stringify(doc, null, 2), 'utf-8');
  } catch (error) {
    aiLogger.error(`[subagentPersistence] 保存预置禁用状态失败: ${String(error)}`);
    throw error;
  }
}
