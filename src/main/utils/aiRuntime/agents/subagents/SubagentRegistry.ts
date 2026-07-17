// info 子智能体注册中心单例
// info 统一管理预置（builtin）+ 自定义（custom）子智能体
// info 提供权限过滤的可调用清单（供主 Agent 提示词注入 + spawn_subagent 校验）

import { randomUUID } from 'crypto';
import type { FeatureAgentType } from '../../core/agentLifecycle';
import type {
  SubagentConfig,
  CreateCustomSubagentParams,
  UpdateCustomSubagentParams,
} from './types';
import { BUILTIN_SUBAGENTS } from './builtinRegistry';
import {
  loadCustomAgents,
  saveCustomAgents,
  loadBuiltinDisabled,
  saveBuiltinDisabled,
} from './subagentPersistence';
import { aiLogger } from '../../../logger';

// info slug 合法字符校验（小写字母/数字/连字符）
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// info 子智能体注册中心
export class SubagentRegistry {
  // info 自定义子智能体配置（内存缓存，持久化到 customAgents.json）
  private customAgents: Map<string, SubagentConfig> = new Map();

  // info 预置子智能体禁用状态（持久化到 subagentSettings.json）
  private builtinDisabled: Set<string> = new Set();

  // info 是否已从磁盘加载
  private loaded = false;

  // info 从磁盘加载自定义 + 预置禁用状态（幂等）
  async load(): Promise<void> {
    if (this.loaded) {
      return;
    }
    const [customAgents, builtinDisabled] = await Promise.all([
      loadCustomAgents(),
      loadBuiltinDisabled(),
    ]);
    this.customAgents.clear();
    for (const agent of customAgents) {
      this.customAgents.set(agent.id, agent);
    }
    this.builtinDisabled = builtinDisabled;
    this.loaded = true;
    aiLogger.info(
      `[SubagentRegistry] 加载完成: 自定义 ${this.customAgents.size} 个，预置禁用 ${this.builtinDisabled.size} 个`,
    );
  }

  // info 列出全部子智能体（预置在前 + 自定义在后）
  listAll(): SubagentConfig[] {
    return [...BUILTIN_SUBAGENTS, ...Array.from(this.customAgents.values())];
  }

  // info 预置子智能体启用状态映射（id → enabled）
  getBuiltinStates(): Record<string, boolean> {
    const states: Record<string, boolean> = {};
    for (const builtin of BUILTIN_SUBAGENTS) {
      states[builtin.id] = !this.builtinDisabled.has(builtin.id);
    }
    return states;
  }

  // info 解析指定主 Agent 可调用的子智能体清单
  // info 预置：enabled 的全部返回（不受 allowedCallers 限制）
  // info 自定义：allowedCallers 为空或包含 callerAgentType 才返回
  resolveCallableSubagents(callerAgentType: FeatureAgentType): SubagentConfig[] {
    const result: SubagentConfig[] = [];

    // info 预置：未禁用的全部可调
    for (const builtin of BUILTIN_SUBAGENTS) {
      if (!this.builtinDisabled.has(builtin.id)) {
        result.push(builtin);
      }
    }

    // info 自定义：allowedCallers 为空（全部可调）或包含 caller
    for (const agent of this.customAgents.values()) {
      const allowed = agent.allowedCallers;
      if (!allowed || allowed.length === 0 || allowed.includes(callerAgentType)) {
        result.push(agent);
      }
    }

    return result;
  }

  // info 按 ID 获取单个子智能体配置
  getById(agentId: string): SubagentConfig | null {
    // info 预置
    const builtin = BUILTIN_SUBAGENTS.find((a) => a.id === agentId);
    if (builtin) {
      return builtin;
    }
    // info 自定义
    return this.customAgents.get(agentId) ?? null;
  }

  // info 校验调用权限（spawn_subagent 执行前置校验）
  canCall(callerAgentType: FeatureAgentType, agentId: string): boolean {
    const agent = this.getById(agentId);
    if (!agent) {
      return false;
    }

    // info 预置：未禁用即可调
    if (agent.source === 'builtin') {
      return !this.builtinDisabled.has(agentId);
    }

    // info 自定义：allowedCallers 为空（全部可调）或包含 caller
    const allowed = agent.allowedCallers;
    return !allowed || allowed.length === 0 || allowed.includes(callerAgentType);
  }

  // info 创建自定义子智能体（slug 去重 + 格式校验）
  async createCustom(params: CreateCustomSubagentParams): Promise<SubagentConfig> {
    await this.load();

    // info 字段校验
    this.validateCreateParams(params);

    // info slug 去重（与预置 + 已有自定义）
    const id = `custom:${params.slug}`;
    if (this.getById(id)) {
      throw new Error('英文标识已存在');
    }

    const now = Date.now();
    const agent: SubagentConfig = {
      id,
      name: params.name,
      source: 'custom',
      systemPrompt: params.systemPrompt,
      whenToCall: params.whenToCall,
      tools: params.tools,
      mcpServers: params.mcpServers,
      mcpMode: params.mcpMode,
      modelRef: params.modelRef ?? null,
      memory: params.memory,
      allowedCallers: params.allowedCallers,
      createdAt: now,
      updatedAt: now,
    };

    this.customAgents.set(id, agent);
    await this.persistCustom();
    aiLogger.info(`[SubagentRegistry] 创建自定义子智能体: ${id}`);
    return agent;
  }

  // info 更新自定义子智能体（slug 不可改）
  async updateCustom(params: UpdateCustomSubagentParams): Promise<SubagentConfig> {
    await this.load();

    const { agentId, patch } = params;
    const existing = this.customAgents.get(agentId);
    if (!existing) {
      throw new Error('子智能体不存在');
    }
    if (existing.source !== 'custom') {
      throw new Error('预置子智能体不可编辑');
    }

    // info 合并更新（id/source/createdAt 不可改）
    const updated: SubagentConfig = {
      ...existing,
      ...patch,
      id: existing.id,
      source: existing.source,
      createdAt: existing.createdAt,
      updatedAt: Date.now(),
    };

    this.customAgents.set(agentId, updated);
    await this.persistCustom();
    aiLogger.info(`[SubagentRegistry] 更新自定义子智能体: ${agentId}`);
    return updated;
  }

  // info 删除自定义子智能体
  async deleteCustom(agentId: string): Promise<void> {
    await this.load();

    const existing = this.customAgents.get(agentId);
    if (!existing) {
      throw new Error('子智能体不存在');
    }
    if (existing.source !== 'custom') {
      throw new Error('预置子智能体不可删除');
    }

    this.customAgents.delete(agentId);
    await this.persistCustom();
    aiLogger.info(`[SubagentRegistry] 删除自定义子智能体: ${agentId}`);
  }

  // info 启用/禁用预置子智能体
  async toggleBuiltin(agentId: string, enabled: boolean): Promise<void> {
    const builtin = BUILTIN_SUBAGENTS.find((a) => a.id === agentId);
    if (!builtin) {
      throw new Error('预置子智能体不存在');
    }

    if (enabled) {
      this.builtinDisabled.delete(agentId);
    } else {
      this.builtinDisabled.add(agentId);
    }
    await saveBuiltinDisabled(this.builtinDisabled);
    aiLogger.info(`[SubagentRegistry] 预置子智能体 ${agentId} ${enabled ? '启用' : '禁用'}`);
  }

  // info 创建参数校验
  private validateCreateParams(params: CreateCustomSubagentParams): void {
    if (!params.name?.trim()) {
      throw new Error('名称不能为空');
    }
    if (!params.slug?.trim()) {
      throw new Error('英文标识不能为空');
    }
    if (!SLUG_PATTERN.test(params.slug)) {
      throw new Error('英文标识格式无效（仅允许小写字母/数字/连字符）');
    }
    if (!params.whenToCall?.trim()) {
      throw new Error('何时调用不能为空');
    }
    if (!params.tools || params.tools.length === 0) {
      throw new Error('工具白名单不能为空');
    }
  }

  // info 持久化自定义子智能体到磁盘
  private async persistCustom(): Promise<void> {
    await saveCustomAgents(Array.from(this.customAgents.values()));
  }
}

// info 全局单例
let registryInstance: SubagentRegistry | null = null;

// info 获取 SubagentRegistry 单例
export function getSubagentRegistry(): SubagentRegistry {
  if (!registryInstance) {
    registryInstance = new SubagentRegistry();
  }
  return registryInstance;
}

// info 重置单例（仅测试用）
export function resetSubagentRegistry(): void {
  registryInstance = null;
}

// info 生成子智能体执行 partId（spawn_subagent 调用时唯一）
export function generateSubagentPartId(): string {
  return randomUUID();
}
