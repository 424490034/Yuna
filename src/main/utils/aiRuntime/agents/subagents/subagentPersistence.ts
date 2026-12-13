// info 子智能体持久化层
// info 自定义子智能体配置 → userData/customAgents.json
// info 预置子智能体禁用状态 → userData/subagentSettings.json

import { app } from 'electron';
import { join } from 'path';
import { readFile, writeFile, mkdir } from 'fs/promises';
import type {
  AgentConfig,
  CreateCustomAgentParams,
  UpdateCustomAgentParams,
} from './types';
import { parseStringList } from './capabilityAllowlist';
import { aiLogger } from '../../../logger';

// info 获取持久化目录（userData）
function getPersistDir(): string {
  return app.getPath('userData');
}

// info 自定义子智能体持久化结构
interface CustomAgentsDocument {
  agents: AgentConfig[];
}

// info 预置禁用状态持久化结构
interface BuiltinSettingsDocument {
  builtinDisabled: string[];
}

// info 迁移旧格式数据到新 AgentConfig
// info 处理旧字段映射：allowedCallers → callableAsSubagent, tools → disabledTools, mcpServers+mcpMode → mcps, instructions → systemPrompt
export function migrateAgentConfig(
  config: Record<string, unknown>,
): AgentConfig {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const old = config as any;

  return {
    // 基础字段
    id: old.id ?? '',
    name: old.name ?? '',
    source: old.source ?? 'custom',

    // Basic Tab — 迁移
    avatar: old.avatar ?? '🤖',
    description: old.description ?? '',
    systemPrompt: old.systemPrompt ?? old.instructions ?? '',
    modelRef: old.modelRef ?? null,
    planModelRef: old.planModelRef ?? null,
    smallModelRef: old.smallModelRef ?? null,
    permissionMode: old.permissionMode ?? 'default',
    // info 旧 allowedCallers 非空 → callableAsSubagent: true
    callableAsSubagent:
      old.callableAsSubagent ??
      (old.allowedCallers
        ? Array.isArray(old.allowedCallers) && old.allowedCallers.length > 0
        : true),
    apiCallable: old.apiCallable ?? false,
    heartbeatEnabled: old.heartbeatEnabled ?? false,
    heartbeatInterval: old.heartbeatInterval ?? undefined,

    // Prompt Tab
    whenToCall: old.whenToCall ?? '',
    memory: old.memory ?? undefined,

    // Tools Tab — 迁移
    // info 旧 tools 白名单 → disabledTools 空数组（全部启用，安全默认值）
    disabledTools: old.disabledTools ?? [],
    // info 旧 mcpServers + mcpMode → mcps（mcpMode === 'disabled' 时为空数组）
    mcps:
      old.mcps ??
      (old.mcpServers
        ? old.mcpMode === 'disabled'
          ? []
          : old.mcpServers
        : []),
    // info Skills 白名单与显式技能路径：未声明保持 undefined（继承全部），兼容数组或逗号分隔字符串
    skills: parseStringList(old.skills),
    skillPaths: parseStringList(old.skillPaths),

    // Advanced Tab
    envVars: old.envVars ?? {},
    maxTurns: old.maxTurns ?? undefined,

    // 元数据
    createdAt: old.createdAt ?? undefined,
    updatedAt: old.updatedAt ?? undefined,
  };
}

// info 加载全部自定义子智能体（文件不存在或解析失败返回空数组）
// info 自动迁移旧格式数据到新 AgentConfig
export async function loadCustomAgents(): Promise<AgentConfig[]> {
  try {
    const filePath = join(getPersistDir(), 'customAgents.json');
    const raw = await readFile(filePath, 'utf-8');
    const doc = JSON.parse(raw) as { agents: Record<string, unknown>[] };
    if (!doc || !Array.isArray(doc.agents)) {
      return [];
    }
    return doc.agents
      .filter((a) => a && a.id)
      .map((a) => migrateAgentConfig(a));
  } catch (error) {
    // info 文件不存在视为空，其他错误记录
    aiLogger.info(
      `[subagentPersistence] 加载自定义子智能体为空: ${String(error)}`,
    );
    return [];
  }
}

// info 保存全部自定义子智能体
export async function saveCustomAgents(agents: AgentConfig[]): Promise<void> {
  try {
    const persistDir = getPersistDir();
    await mkdir(persistDir, { recursive: true });
    const filePath = join(persistDir, 'customAgents.json');
    const doc: CustomAgentsDocument = { agents };
    await writeFile(filePath, JSON.stringify(doc, null, 2), 'utf-8');
  } catch (error) {
    aiLogger.error(
      `[subagentPersistence] 保存自定义子智能体失败: ${String(error)}`,
    );
    throw error;
  }
}

// info 创建自定义子智能体并持久化
export async function createCustomSubagent(
  params: CreateCustomAgentParams,
): Promise<AgentConfig> {
  const agents = await loadCustomAgents();
  const now = Date.now();
  const newAgent: AgentConfig = {
    id: `custom:${params.slug}`,
    name: params.name,
    source: 'custom',
    avatar: params.avatar ?? '🤖',
    description: params.description,
    systemPrompt: params.systemPrompt,
    modelRef: params.modelRef ?? null,
    planModelRef: params.planModelRef ?? null,
    smallModelRef: params.smallModelRef ?? null,
    permissionMode: params.permissionMode ?? 'plan',
    callableAsSubagent: params.callableAsSubagent ?? true,
    apiCallable: params.apiCallable ?? false,
    heartbeatEnabled: params.heartbeatEnabled ?? false,
    heartbeatInterval: params.heartbeatInterval,
    whenToCall: params.whenToCall,
    memory: params.memory,
    disabledTools: params.disabledTools ?? [],
    mcps: params.mcps ?? [],
    skills: params.skills,
    skillPaths: params.skillPaths,
    envVars: params.envVars,
    maxTurns: params.maxTurns,
    createdAt: now,
    updatedAt: now,
  };
  agents.push(newAgent);
  await saveCustomAgents(agents);
  return newAgent;
}

// info 更新自定义子智能体并持久化（部分更新）
export async function updateCustomSubagent(
  params: UpdateCustomAgentParams,
): Promise<AgentConfig> {
  const agents = await loadCustomAgents();
  const index = agents.findIndex((a) => a.id === params.agentId);
  if (index === -1) {
    throw new Error('子智能体不存在');
  }
  const updated: AgentConfig = {
    ...agents[index],
    ...params.patch,
    id: agents[index].id,
    source: agents[index].source,
    createdAt: agents[index].createdAt,
    updatedAt: Date.now(),
  };
  agents[index] = updated;
  await saveCustomAgents(agents);
  return updated;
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
    aiLogger.info(
      `[subagentPersistence] 加载预置禁用状态为空: ${String(error)}`,
    );
    return new Set();
  }
}

// info 保存预置子智能体禁用状态
export async function saveBuiltinDisabled(
  disabled: Set<string>,
): Promise<void> {
  try {
    const persistDir = getPersistDir();
    await mkdir(persistDir, { recursive: true });
    const filePath = join(persistDir, 'subagentSettings.json');
    const doc: BuiltinSettingsDocument = {
      builtinDisabled: Array.from(disabled),
    };
    await writeFile(filePath, JSON.stringify(doc, null, 2), 'utf-8');
  } catch (error) {
    aiLogger.error(
      `[subagentPersistence] 保存预置禁用状态失败: ${String(error)}`,
    );
    throw error;
  }
}
