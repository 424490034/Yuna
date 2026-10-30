// info 内置 MCP Server 注册表
// info 负责进程内 server 实例的生命周期:启动时预创建、连接 transport、按 builtinId 注入 client transport

import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { aiLogger } from '../../../logger';
import type { BuiltinServerDef } from './types';
import { BUILTIN_SERVER_DEFS } from './defaults';

// info 单个内置 server 的运行时条目
interface BuiltinRegistryEntry {
  // info 内置定义
  def: BuiltinServerDef;
  // info 已连接的 McpServer 实例
  server: import('@modelcontextprotocol/sdk/server/mcp.js').McpServer;
  // info client 侧 transport(供 MCP Client 连接)
  clientTransport: Transport;
}

// info 内置 server 注册表单例
class BuiltinMcpRegistryClass {
  // info builtinId → 运行时条目
  private entries = new Map<string, BuiltinRegistryEntry>();
  // info 正在按需创建中的实例（并发去重）
  private pendingCreates = new Map<
    string,
    Promise<import('@modelcontextprotocol/sdk/server/mcp.js').McpServer | undefined>
  >();
  // info 是否已完成 createAll
  private initialized = false;

  // info 按 builtinId 查找内置定义
  private findDef(builtinId: string): BuiltinServerDef | undefined {
    return BUILTIN_SERVER_DEFS.find((def) => def.builtinId === builtinId);
  }

  // info 启动时创建并连接所有内置 server
  async createAll(): Promise<void> {
    if (this.initialized) {
      return;
    }

    for (const def of BUILTIN_SERVER_DEFS) {
      try {
        // info 非 inMemory 类型的不在进程内创建，由 MCP Client 运行时连接
        // info autoStart=false 的内置 server 默认不创建（按需由运行时按需启动）
        if (def.transport !== 'inMemory' || !def.factory) {
          aiLogger.info(`[BuiltinMcpRegistry] 跳过进程内创建(非 inMemory): ${def.name}`);
          continue;
        }
        if (!def.autoStart) {
          aiLogger.info(`[BuiltinMcpRegistry] 跳过进程内创建(autoStart=false): ${def.name}`);
          continue;
        }

        // info 工厂构造 McpServer 实例(已注册工具)
        const server = await def.factory();

        // info 创建一对链接的 in-memory transport
        const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

        // info server 端连接 transport,开始监听消息
        await server.connect(serverTransport);

        this.entries.set(def.builtinId, { def, server, clientTransport });
        aiLogger.info(`[BuiltinMcpRegistry] 内置 server 已就绪: ${def.name}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        aiLogger.error(`[BuiltinMcpRegistry] 创建内置 server 失败 ${def.name}: ${message}`);
      }
    }

    this.initialized = true;
    aiLogger.info(`[BuiltinMcpRegistry] 共就绪 ${this.entries.size} 个内置 server`);
  }

  // info 判断是否为已知内置 builtinId
  has(builtinId: string): boolean {
    return this.entries.has(builtinId);
  }

  // info 判断内置定义是否可按需创建（inMemory + 提供工厂）
  canCreate(builtinId: string): boolean {
    const def = this.findDef(builtinId);
    return Boolean(def && def.transport === 'inMemory' && def.factory);
  }

  // info 获取已连接的 server 实例（供运行时桥接复用）
  getServer(
    builtinId: string,
  ): import('@modelcontextprotocol/sdk/server/mcp.js').McpServer | undefined {
    return this.entries.get(builtinId)?.server;
  }

  // info 获取 client 侧 transport(供 createTransport inMemory 分支注入)
  getClientTransport(builtinId: string): Transport {
    const entry = this.entries.get(builtinId);
    if (!entry) {
      throw new Error(`未找到内置 server: ${builtinId}`);
    }
    return entry.clientTransport;
  }

  // info 按需创建并登记内置 server（autoStart=false 的 server 由显式启用触发）
  // info 已存在时直接复用；不存在时走 factory + linked transport 创建
  // info 未提供工厂或非 inMemory 类型时返回 undefined；工厂抛错向上传递由调用方提示
  async getOrCreate(
    builtinId: string,
  ): Promise<import('@modelcontextprotocol/sdk/server/mcp.js').McpServer | undefined> {
    const existing = this.entries.get(builtinId);
    if (existing) {
      return existing.server;
    }
    const pending = this.pendingCreates.get(builtinId);
    if (pending) {
      return pending;
    }
    const def = this.findDef(builtinId);
    if (!def || def.transport !== 'inMemory' || !def.factory) {
      return undefined;
    }

    const createPromise = (async () => {
      const server = await def.factory!();
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);
      this.entries.set(builtinId, { def, server, clientTransport });
      aiLogger.info(`[BuiltinMcpRegistry] 内置 server 已按需创建: ${def.name}`);
      return server;
    })();

    this.pendingCreates.set(builtinId, createPromise);
    try {
      return await createPromise;
    } finally {
      this.pendingCreates.delete(builtinId);
    }
  }

  // info 移除并关闭单个内置 server（停用时释放实例与 transport）
  async remove(builtinId: string): Promise<void> {
    const entry = this.entries.get(builtinId);
    if (!entry) {
      return;
    }
    try {
      await entry.server.close();
    } catch (err) {
      aiLogger.warn(`[BuiltinMcpRegistry] 关闭 ${builtinId} 出错: ${String(err)}`);
    }
    this.entries.delete(builtinId);
  }

  // info 为单个会话构建全新的内置 server 实例（不注册进注册表、不占用全局 transport）
  // info 全局实例的 server 端已连接全局 transport，client 端 transport 为一次性消费，
  // info 均无法被会话级工具桥二次连接；per-session 重建与外部 server 桥接语义一致
  // info 直接按定义创建，autoStart=false 的按需 builtin 启用后同样可被会话挂载
  async createSessionInstance(
    builtinId: string,
  ): Promise<import('@modelcontextprotocol/sdk/server/mcp.js').McpServer | undefined> {
    const def = this.findDef(builtinId);
    if (!def?.factory) {
      return undefined;
    }
    try {
      return await def.factory();
    } catch (err) {
      aiLogger.error(`[BuiltinMcpRegistry] 会话级实例创建失败 ${builtinId}: ${String(err)}`);
      return undefined;
    }
  }

  // info 重建单个内置 server(关闭旧实例→重新 factory→createLinkedPair→server.connect)
  // info 用于 reconnection 场景(inMemory transport 一次性消费后,需重建才能再次连接)
  async recreate(builtinId: string): Promise<void> {
    const oldEntry = this.entries.get(builtinId);
    if (!oldEntry) {
      // info 未创建过的按需 builtin 直接走 getOrCreate 建连
      const def = this.findDef(builtinId);
      if (def?.transport === 'inMemory' && def.factory) {
        await this.getOrCreate(builtinId);
        return;
      }
      // info 重建不存在的 server(如 createAll 时失败的)转向 createAll 兜底
      if (!this.initialized) {
        await this.createAll();
      }
      return;
    }

    try {
      await oldEntry.server.close();
    } catch (err) {
      aiLogger.warn(`[BuiltinMcpRegistry] 关闭 ${builtinId} 出错,继续重建: ${String(err)}`);
    }
    this.entries.delete(builtinId);

    try {
      if (!oldEntry.def.factory) {
        aiLogger.warn(`[BuiltinMcpRegistry] ${builtinId} 没有 factory,跳过重建`);
        return;
      }
      const server = await oldEntry.def.factory();
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);
      this.entries.set(builtinId, { def: oldEntry.def, server, clientTransport });
      aiLogger.info(`[BuiltinMcpRegistry] 内置 server 已重建: ${builtinId}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      aiLogger.error(`[BuiltinMcpRegistry] 重建 ${builtinId} 失败: ${message}`);
      throw err;
    }
  }

  // info 关闭所有内置 server
  async shutdown(): Promise<void> {
    for (const [builtinId, entry] of this.entries) {
      try {
        await entry.server.close();
        aiLogger.info(`[BuiltinMcpRegistry] 已关闭内置 server: ${builtinId}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        aiLogger.warn(`[BuiltinMcpRegistry] 关闭 ${builtinId} 出错: ${message}`);
      }
    }
    this.entries.clear();
    this.initialized = false;
  }
}

// info 全局单例
export const BuiltinMcpRegistry = new BuiltinMcpRegistryClass();

// info 初始化入口(应用启动时调用,必须早于 initMcpService)
export async function initBuiltinMcpServers(): Promise<void> {
  await BuiltinMcpRegistry.createAll();
}

