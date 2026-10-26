// 保留项条目定义
export interface KeepEntry {
  // 稳定短标识
  id: string;
  // 相对仓库根的文件或目录路径
  paths: string[];
  // 是否允许零引用（入口直连或纯类型引用）
  allowZeroRefs?: boolean;
}

// 保留根目录前缀，避免路径重复书写
const RUNTIME = 'src/main/utils/aiRuntime';
// 节点服务根目录前缀
const NODE_SERVER = 'src/main/utils/nodeServer/server';
// AI 工具实现根目录前缀
const AI_TOOLS = 'src/main/utils/ai/tools';
// 壁纸非聊天 AI 路由目录
const WALLPAPER_AI = `${NODE_SERVER}/wallpaper/ai`;
// 桌面非聊天 AI 路由目录
const DESKTOP_AI = `${NODE_SERVER}/desktop/ai`;
// 浏览器底座目录前缀
const EDGE_PLAYWRIGHT = `${RUNTIME}/agents/edge/edgePlaywright`;

// 浏览器底座文件清单（不含 AI 工具、提示模板与元素上下文）
const EDGE_PLAYWRIGHT_BASE = [
  'cssCompressor.ts',
  'edgePlaywrightService.ts',
  'edgePlaywrightWire.ts',
  'edgePreload.ts',
  'edgePrepareStep.ts',
  'edgeSession.ts',
  'edgeViewCDPTarget.ts',
  'edgeViewDebugger.ts',
  'edgeViewEmulator.ts',
  'edgeViewFrameInspector.ts',
  'edgeViewGroup.ts',
  'edgeViewGroupService.ts',
  'edgeViewInspector.ts',
  'edgeViewRegistry.ts',
  'electronDebuggerTransport.ts',
  'frameIdRewrite.ts',
  'networkFilter.ts',
  'playwrightTab.ts',
  'types.ts',
].map((file) => `${EDGE_PLAYWRIGHT}/${file}`);

// 旧 AI 体系退役时必须保留的清单
export const KEEP_LIST: KeepEntry[] = [
  {
    // CodeCli 设置页共用的运行时与服务端路由
    id: 'codeCli',
    paths: [`${RUNTIME}/codeCli`, `${NODE_SERVER}/ai/codeCli`],
  },
  {
    // OpenClaw 对外网关
    id: 'gateway',
    paths: [`${RUNTIME}/gateway`],
  },
  {
    // Trace 管理页与回合追踪
    id: 'observability',
    paths: [`${RUNTIME}/observability`],
  },
  {
    // 多链路共用的 MCP 底座
    id: 'mcp',
    paths: [`${RUNTIME}/mcp`],
  },
  {
    // 多链路共用的核心公共模块
    id: 'core',
    paths: [
      `${RUNTIME}/core/session`,
      `${RUNTIME}/core/sessionManager.ts`,
      `${RUNTIME}/core/tools`,
      `${RUNTIME}/core/types`,
      `${RUNTIME}/core/chatStreamAdapter.ts`,
      `${RUNTIME}/core/memory`,
      `${RUNTIME}/skills`,
    ],
  },
  {
    // OpenClaw 渠道适配目录
    id: 'channels',
    paths: [`${NODE_SERVER}/channels`],
  },
  {
    // 被多处纯类型引用的流式类型定义
    id: 'core/stream/types.ts',
    paths: [`${RUNTIME}/core/stream/types.ts`],
    allowZeroRefs: true,
  },
  {
    // Edge 浏览器的 IPC 宿主底座
    id: 'edgeIpc',
    paths: [`${RUNTIME}/agents/edge/edgeIpc`],
  },
  {
    // Edge 浏览器本体能力，入口 import 可能位于主进程启动文件
    id: 'edgePlaywright',
    paths: EDGE_PLAYWRIGHT_BASE,
    allowZeroRefs: true,
  },
  {
    // 壁纸工具装配层、工具实现与非聊天 AI 路由
    id: 'wallpaper',
    paths: [
      `${RUNTIME}/agents/wallpaper/wallpaperTools.ts`,
      `${AI_TOOLS}/wallpaper`,
      `${WALLPAPER_AI}/keywords.ts`,
      `${WALLPAPER_AI}/recommend.ts`,
      `${WALLPAPER_AI}/styleMatch.ts`,
      `${WALLPAPER_AI}/skills.ts`,
    ],
  },
  {
    // 桌面工具装配层与非聊天 AI 路由（无 ai/tools/desktop 专属实现）
    id: 'desktop',
    paths: [
      `${RUNTIME}/agents/desktop/desktopTools.ts`,
      `${DESKTOP_AI}/classify.ts`,
      `${DESKTOP_AI}/organize.ts`,
      `${DESKTOP_AI}/wallpaperSuggest.ts`,
      `${DESKTOP_AI}/skills.ts`,
    ],
  },
  {
    // DeepSeek Harness runtime，可能仅由管理页按需加载
    id: 'runtimes/dsh',
    paths: [`${RUNTIME}/runtimes/dsh`],
    allowZeroRefs: true,
  },
  {
    // 子代理其余可保留文件（不含 Mastra 专属四文件）
    id: 'subagents',
    paths: [
      `${RUNTIME}/agents/subagents/SubagentRegistry.ts`,
      `${RUNTIME}/agents/subagents/subagentRunner.ts`,
      `${RUNTIME}/agents/subagents/subagentPersistence.ts`,
      `${RUNTIME}/agents/subagents/subagentPrompt.ts`,
      `${RUNTIME}/agents/subagents/subagentToolInjector.ts`,
      `${RUNTIME}/agents/subagents/callerToolResolver.ts`,
      `${RUNTIME}/agents/subagents/builtinOverride.ts`,
      `${RUNTIME}/agents/subagents/builtinRegistry.ts`,
      `${RUNTIME}/agents/subagents/types.ts`,
    ],
  },
  {
    // 降级冻结：会话运行时
    id: 'agentSession',
    paths: [`${RUNTIME}/agentSession`],
  },
  {
    // 降级冻结：Mastra 编排入口
    id: 'mastra/mastraInstance.ts',
    paths: [`${RUNTIME}/mastra/mastraInstance.ts`],
  },
  {
    // 降级冻结：代理生命周期
    id: 'core/agentLifecycle.ts',
    paths: [`${RUNTIME}/core/agentLifecycle.ts`],
  },
  {
    // 降级冻结：提示词装配
    id: 'core/promptAssembler.ts',
    paths: [`${RUNTIME}/core/promptAssembler.ts`],
  },
  {
    // 降级冻结：工具执行器
    id: 'core/tools/toolExecutor.ts',
    paths: [`${RUNTIME}/core/tools/toolExecutor.ts`],
  },
  {
    // 降级冻结：Edge 聊天上下文提供者
    id: 'core/stream/context/EdgeChatContextProvider.ts',
    paths: [`${RUNTIME}/core/stream/context/EdgeChatContextProvider.ts`],
  },
  {
    // 降级冻结：Edge 转向续跑
    id: 'core/stream/context/edgeSteerContinuation.ts',
    paths: [`${RUNTIME}/core/stream/context/edgeSteerContinuation.ts`],
  },
  {
    // 降级冻结：共享流式聊天
    id: 'nodeServer/ai/shared/streamChat.ts',
    paths: [`${NODE_SERVER}/ai/shared/streamChat.ts`],
  },
  {
    // 降级冻结：终端会话路由
    id: 'nodeServer/router/terminal/sessions.ts',
    paths: ['src/main/utils/nodeServer/router/terminal/sessions.ts'],
  },
  {
    // 降级冻结：AI 会话服务
    id: 'nodeServer/ai/sessions.ts',
    paths: [`${NODE_SERVER}/ai/sessions.ts`],
  },
];
