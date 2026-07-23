/**
 * 渠道 MCP 服务
 *
 * 负责在渠道消息处理前，确保 Agent 配置的 MCP 服务器已连接。
 * MCP 工具通过 McpToolAdapter 注册到 ToolRegistry，AiRuntimeCore 自动发现。
 *
 * 参考：Cherry Studio buildMcpServers (settingsBuilder.ts)
 */

import { aiLogger } from '../../../logger';
import { McpClientRuntime } from '../../../aiRuntime/mcp/McpClientRuntime';
import { McpServerStore } from '../../store/ai/mcp';
import { syncMcpToolsToRegistry } from '../../../aiRuntime/mcp/McpToolAdapter';

// info 日志上下文
const CONTEXT = 'ChannelMcpService';

// info MCP 服务器连接超时时间
const MCP_CONNECT_TIMEOUT_MS = 5_000;

// info 渠道 MCP 服务
class ChannelMcpService {
  /**
   * 确保 Agent 配置的 MCP 服务器已连接
   * 遍历 agent.mcps 列表，对每个未连接的 MCP 服务器发起连接
   * 连接超时 5 秒，失败不影响主流程
   */
  async ensureMcpServersConnected(mcps: string[]): Promise<void> {
    if (!mcps || mcps.length === 0) return;

    for (const mcpId of mcps) {
      try {
        const runtimeInfo = McpClientRuntime.getRuntimeInfo(mcpId);
        if (runtimeInfo.status === 'connected' || runtimeInfo.status === 'connecting') {
          continue;
        }

        // info 检查 MCP 配置是否存在
        const config = await McpServerStore.getById(mcpId);
        if (!config) {
          aiLogger.warn(`[${CONTEXT}] MCP 服务器配置不存在: ${mcpId}`);
          continue;
        }

        // info 连接 MCP 服务器（带超时）
        await Promise.race([
          McpClientRuntime.connect(mcpId),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error(`MCP 连接超时: ${mcpId}`)), MCP_CONNECT_TIMEOUT_MS),
          ),
        ]);

        aiLogger.info(`[${CONTEXT}] MCP 服务器已连接: ${mcpId}`);
      } catch (err) {
        // info 非关键操作，失败不影响主流程
        aiLogger.warn(`[${CONTEXT}] MCP 服务器连接失败: ${mcpId}`, err);
      }
    }
  }

  /**
   * 同步 MCP 工具到 ToolRegistry
   * 确保所有已连接的 MCP 服务器的工具都已注册到 ToolRegistry
   */
  async syncMcpTools(): Promise<void> {
    try {
      await syncMcpToolsToRegistry();
    } catch (err) {
      aiLogger.warn(`[${CONTEXT}] MCP 工具同步失败`, err);
    }
  }

  /**
   * 完整的 MCP 准备流程：连接 + 同步工具
   * 在渠道消息处理前调用
   */
  async prepareForAgent(mcps: string[]): Promise<void> {
    if (!mcps || mcps.length === 0) return;
    await this.ensureMcpServersConnected(mcps);
    await this.syncMcpTools();
  }
}

export const channelMcpService = new ChannelMcpService();