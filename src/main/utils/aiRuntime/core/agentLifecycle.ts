import type { FeatureAgent } from '../agents/shared/featureAgent';
import { createEdgeAiAgent, resetEdgeAiAgent } from '../agents/EdgeAiAgent';
import {
  createWallpaperAiAgent,
  resetWallpaperAiAgent,
} from '../agents/WallpaperAiAgent';
import {
  createDesktopAiAgent,
  resetDesktopAiAgent,
} from '../agents/DesktopAiAgent';
import {
  getTerminalAiAgent,
  resetTerminalAiAgent,
} from '../agents/TerminalAiAgent';
import {
  getAppAiAgent,
  resetAppAiAgent,
} from '../agents/AppAiAgent';
import { resetAiRuntimeCore } from './AiRuntimeCore';
import { aiLogger } from '../../logger';

// info Feature Agent 类型
export type FeatureAgentType = 'system' | 'edge' | 'wallpaper' | 'desktop' | 'terminal' | 'app';

// info Agent 生命周期状态
export type AgentStatus = 'uninitialized' | 'initializing' | 'ready' | 'error' | 'destroyed';

// info Agent 运行时信息
export interface AgentRuntimeInfo {
  // info Agent 类型
  type: FeatureAgentType;
  // info 当前状态
  status: AgentStatus;
  // info 创建时间
  createdAt: number;
  // info 错误信息
  error?: string;
}

// info Agent 生命周期管理器
// info 统一管理所有 FeatureAgent 的创建、初始化、销毁
export class AgentLifecycleManager {
  // info Agent 实例缓存
  private agents: Map<FeatureAgentType, FeatureAgent> = new Map();
  // info Agent 运行时信息
  private agentInfos: Map<FeatureAgentType, AgentRuntimeInfo> = new Map();

  // info 创建并初始化指定类型的 FeatureAgent
  async create(type: FeatureAgentType): Promise<FeatureAgent> {
    const existing = this.agents.get(type);
    if (existing) {
      aiLogger.info(`[AgentLifecycle] Agent 已存在，返回缓存: ${type}`);
      return existing;
    }

    const info: AgentRuntimeInfo = {
      type,
      status: 'initializing',
      createdAt: Date.now(),
    };
    this.agentInfos.set(type, info);

    try {
      aiLogger.info(`[AgentLifecycle] 开始创建 Agent: ${type}`);

      let agent: FeatureAgent;
      switch (type) {
        case 'edge':
          agent = createEdgeAiAgent();
          break;
        case 'wallpaper':
          agent = createWallpaperAiAgent();
          break;
        case 'desktop':
          agent = createDesktopAiAgent();
          break;
        case 'terminal':
          agent = getTerminalAiAgent();
          break;
        case 'app':
          agent = getAppAiAgent();
          break;
        default:
          throw new Error(`不支持的 Agent 类型: ${type}`);
      }

      // info 验证工具集和系统提示词可用
      const tools = agent.getTools();
      if (!tools || tools.length === 0) {
        throw new Error(`Agent ${type} 工具集为空`);
      }

      // info 预加载系统提示词以验证 Skills 加载
      await agent.getSystemPrompt();

      this.agents.set(type, agent);
      info.status = 'ready';
      aiLogger.info(
        `[AgentLifecycle] Agent 创建成功: ${type}, tools=${tools.length}`,
      );

      return agent;
    } catch (error) {
      info.status = 'error';
      info.error = error instanceof Error ? error.message : String(error);
      aiLogger.error(
        `[AgentLifecycle] Agent 创建失败: ${type}, error=${info.error}`,
      );
      throw error;
    }
  }

  // info 获取指定类型的 Agent（需先调用 create）
  get(type: FeatureAgentType): FeatureAgent | null {
    return this.agents.get(type) ?? null;
  }

  // info 获取 Agent 运行时信息
  getInfo(type: FeatureAgentType): AgentRuntimeInfo | null {
    return this.agentInfos.get(type) ?? null;
  }

  // info 列出所有已创建的 Agent
  listAgents(): AgentRuntimeInfo[] {
    return Array.from(this.agentInfos.values());
  }

  // info 销毁指定类型的 Agent
  async destroy(type: FeatureAgentType): Promise<void> {
    const info = this.agentInfos.get(type);
    if (info) {
      info.status = 'destroyed';
    }

    const agent = this.agents.get(type);
    if (agent) {
      await agent.clearAllSessions();
    }

    // info 重置单例
    switch (type) {
      case 'edge':
        resetEdgeAiAgent();
        break;
      case 'wallpaper':
        resetWallpaperAiAgent();
        break;
      case 'desktop':
        resetDesktopAiAgent();
        break;
      case 'terminal':
        resetTerminalAiAgent();
        break;
      case 'app':
        resetAppAiAgent();
        break;
    }

    this.agents.delete(type);
    aiLogger.info(`[AgentLifecycle] Agent 已销毁: ${type}`);
  }

  // info 销毁所有 Agent
  async destroyAll(): Promise<void> {
    const types: FeatureAgentType[] = ['edge', 'wallpaper', 'desktop', 'terminal', 'app'];
    for (const type of types) {
      await this.destroy(type);
    }

    // info 重置 AiRuntimeCore 单例
    resetAiRuntimeCore();
    aiLogger.info('[AgentLifecycle] 所有 Agent 已销毁，AiRuntimeCore 已重置');
  }

  // info 重新加载配置（驱动所有 Agent 重建）
  async reload(): Promise<void> {
    aiLogger.info('[AgentLifecycle] 开始热重载所有 Agent');

    const types: FeatureAgentType[] = ['edge', 'wallpaper', 'desktop', 'terminal', 'app'];

    // info 先销毁所有现有 Agent
    for (const type of types) {
      await this.destroy(type);
    }

    // info 重置核心运行时
    resetAiRuntimeCore();

    // info 重新创建所有 Agent
    const results: Array<{ type: FeatureAgentType; success: boolean; error?: string }> = [];
    for (const type of types) {
      try {
        await this.create(type);
        results.push({ type, success: true });
      } catch (error) {
        results.push({
          type,
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const successCount = results.filter((r) => r.success).length;
    aiLogger.info(
      `[AgentLifecycle] 热重载完成: ${successCount}/${results.length} 成功`,
    );

    if (successCount < results.length) {
      const failures = results
        .filter((r) => !r.success)
        .map((r) => `${r.type}: ${r.error}`)
        .join('; ');
      throw new Error(`部分 Agent 重载失败: ${failures}`);
    }
  }
}

// info 全局单例
let lifecycleInstance: AgentLifecycleManager | null = null;

// info 获取 AgentLifecycleManager 单例
export function getAgentLifecycleManager(): AgentLifecycleManager {
  if (!lifecycleInstance) {
    lifecycleInstance = new AgentLifecycleManager();
  }
  return lifecycleInstance;
}

// info 重置 AgentLifecycleManager 单例
export async function resetAgentLifecycleManager(): Promise<void> {
  if (lifecycleInstance) {
    await lifecycleInstance.destroyAll();
  }
  lifecycleInstance = null;
}
