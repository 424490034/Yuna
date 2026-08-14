// info Mastra 集成层 — 实例单例 + LibSQL 本地存储
// info 子智能体编排与跨会话长期记忆的运行时底座
// info 构建于 AI SDK 之上（项目已用 ai@6），model 用 'provider/model' 字符串与项目 modelRef 一致
// info TD-002 已清理：原 LibSQLVector 死代码移除（semanticRecall=false 时 vector 实例不被使用）
// info semantic recall 改由 MemoryService 的 FTS5 + BM25 实现（独立 SQLite，不依赖 embedding）

import { app } from 'electron';
import { join } from 'path';
import { LibSQLStore } from '@mastra/libsql';
import type { Agent } from '@mastra/core/agent';
import { Mastra } from '@mastra/core';
import { aiLogger } from '../../logger';

// info Mastra 实例单例
let mastraInstance: Mastra | null = null;

// info 共享 LibSQLStore 单例（消息历史 + working memory 存储）
let storageInstance: LibSQLStore | null = null;

// info 获取 Mastra 数据库文件路径（userData/mastra.db）
function getMastraDbPath(): string {
  return `file:${join(app.getPath('userData'), 'mastra.db')}`;
}

// info 获取共享 LibSQLStore（消息历史 + working memory）
// info LibSQL 纯 JS 客户端，无原生模块，Electron 打包友好
export function getMastraStorage(): LibSQLStore {
  if (!storageInstance) {
    storageInstance = new LibSQLStore({
      id: 'yuna-mastra-storage',
      url: getMastraDbPath(),
    });
    aiLogger.info('[mastraInstance] LibSQLStore 已创建');
  }
  return storageInstance;
}

// info 解析全部子智能体为 Mastra Agent（预置 + 自定义）
// info 由 SubagentRegistry 提供，运行时动态加载
async function resolveAllSubagentMastraAgents(): Promise<Record<string, Agent>> {
  try {
    const { getSubagentRegistry } = await import('../agents/subagents/SubagentRegistry');
    const { buildAllMastraAgents } = await import('../agents/subagents/mastraAgentFactory');
    const registry = getSubagentRegistry();
    await registry.load();
    const configs = registry.listAll();
    return buildAllMastraAgents(configs);
  } catch (err) {
    aiLogger.warn(`[mastraInstance] 加载子智能体失败，使用空注册: ${String(err)}`);
    return {};
  }
}

// info 初始化 Mastra 实例（注册子智能体 + 配置本地存储）
export async function initMastra(): Promise<Mastra> {
  if (mastraInstance) {
    return mastraInstance;
  }

  const agents = await resolveAllSubagentMastraAgents();
  mastraInstance = new Mastra({
    storage: getMastraStorage(),
    agents,
  });

  aiLogger.info('[mastraInstance] Mastra 实例已初始化');
  return mastraInstance;
}

// info 获取 Mastra 实例（需先调用 initMastra）
export function getMastra(): Mastra {
  if (!mastraInstance) {
    throw new Error('[mastraInstance] Mastra 未初始化，请先调用 initMastra()');
  }
  return mastraInstance;
}

// info 确保 Mastra 已初始化（惰性初始化，未初始化则自动 initMastra）
// info 子智能体调用入口（spawn_subagent / @ 切换）使用，避免改主进程启动流程
export async function ensureMastra(): Promise<Mastra> {
  if (!mastraInstance) {
    return initMastra();
  }
  return mastraInstance;
}

// info 重建 Mastra 实例（子智能体增删改后调用，storage 单例复用不重建）
export async function rebuildMastra(): Promise<Mastra> {
  mastraInstance = null;
  return initMastra();
}

// info 重置全部单例（用于测试）
export function resetMastraInstance(): void {
  mastraInstance = null;
  storageInstance = null;
}
