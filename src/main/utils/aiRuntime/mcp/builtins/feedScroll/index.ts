// info FeedScroll 内置 MCP Server（完整版：6 工具）
// info 内容聚合工具族（11 源拉取/正文读取/图片落盘/浏览历史/分享准备/定时刷），核心实现 vendor 自
// info dsh-feed-scroll（MIT，vendor/ 目录原样保留；第三方声明见 THIRD_PARTY_NOTICES.md）
// info yuna 适配：
// info   1. 分享不依赖 qqbot_send_file：feed_share 准备封面路径，渠道会话交给 send_file_to_channel
// info   2. 定时刷不依赖 agent.followup：feed_watch 接入 yuna Gateway cron，到点唤醒 agent 自行开刷
// info   3. 状态目录：yuna userData 下托管（vendor 默认 ~/.dsh/feed-scroll 由配置覆盖）
// info   4. sharp：vendor loadSharp 按 dsh profiles 目录发现，在 yuna 内落空时优雅降级（WebP 不转码）

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { aiLogger } from '../../../../logger';
import { registerFeedScrollTool } from './tools/scroll';
import { registerFeedReadTool } from './tools/read';
import { registerGrabImageTool } from './tools/grabImage';
import { registerFeedHistoryTool } from './tools/history';
import { registerFeedShareTool } from './tools/share';
import { registerFeedWatchTool } from './tools/watch';

/**
 * 创建内容聚合内置 MCP Server（6 工具）
 * @returns MCP server 实例（registry 经 InMemory transport 挂载）
 */
export function createFeedScrollServer(): McpServer {
  const server = new McpServer(
    { name: 'feed-scroll', version: '0.2.0' },
    { capabilities: { tools: {} } },
  );

  // info 依次注册六个工具（每个工具独立模块，避免单文件膨胀）
  registerFeedScrollTool(server);
  registerFeedReadTool(server);
  registerGrabImageTool(server);
  registerFeedHistoryTool(server);
  registerFeedShareTool(server);
  registerFeedWatchTool(server);

  aiLogger.info('[FeedScroll] 内置内容聚合 MCP server 已创建（6 工具）');
  return server;
}
